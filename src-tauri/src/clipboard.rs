//! Session-only text, URL and image history. Never serialize this model to a file or log it.
use serde::Serialize;
pub const MAX_ITEMS: usize = 100;
pub const MAX_TEXT_BYTES: usize = 32 * 1024;
pub const MAX_HISTORY_BYTES: usize = 96 * 1024 * 1024;
pub const MAX_TEXT_HISTORY_BYTES: usize = 1024 * 1024;
pub const MAX_IMAGE_BYTES: usize = crate::clipboard_image::MAX_RGBA_BYTES;
#[derive(Clone, Serialize)]
pub struct ImageInfo {
    pub width: u32,
    pub height: u32,
    pub bytes: usize,
    pub thumbnail: String,
}
#[derive(Clone)]
pub struct ImageData {
    pub png: std::sync::Arc<Vec<u8>>,
    pub info: ImageInfo,
}

#[derive(Clone, Serialize)]
pub struct Item {
    pub id: u64,
    pub text: String,
    pub pinned: bool,
    pub timestamp: u64,
    pub recency: u64,
    pub image: Option<ImageInfo>,
    #[serde(skip)]
    pub image_data: Option<ImageData>,
    #[serde(skip)]
    pin_order: u64,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub enabled: bool,
    pub count: usize,
    pub revision: u64,
    pub can_undo: bool,
    pub undo_id: Option<u64>,
    pub undo_remaining_ms: u64,
    pub remember_monitoring: bool,
    pub image_capture: bool,
    pub error: Option<&'static str>,
}
#[derive(Serialize)]
pub struct Snapshot {
    pub status: Status,
    pub items: Vec<Item>,
}
#[derive(Default)]
pub struct History {
    pub enabled: bool,
    pub revision: u64,
    pub error: Option<&'static str>,
    items: Vec<Item>,
    undo: Option<Deletion>,
    pub remember_monitoring: bool,
    pub image_capture: bool,
    pub capture_epoch: u64,
    next_id: u64,
    next_recency: u64,
    next_pin: u64,
    pub skip_sequence: u32,
}
pub const UNDO_DURATION: std::time::Duration = std::time::Duration::from_secs(6);
struct Deletion {
    at: usize,
    following: Option<u64>,
    item: Item,
    id: u64,
    deadline: std::time::Instant,
}
impl History {
    pub fn configure_images(&mut self, enabled: bool) {
        self.capture_epoch = self.capture_epoch.wrapping_add(1);
        self.image_capture = enabled;
        self.changed();
    }
    pub fn accepts_capture(&self, epoch: u64) -> bool {
        self.enabled && self.capture_epoch == epoch
    }
    pub fn status(&self) -> Status {
        let undo = self.live_undo();
        Status {
            enabled: self.enabled,
            count: self.items.len(),
            revision: self.revision,
            can_undo: undo.is_some(),
            undo_id: undo.map(|u| u.id),
            undo_remaining_ms: undo.map_or(0, |u| {
                u.deadline
                    .saturating_duration_since(std::time::Instant::now())
                    .as_millis() as u64
            }),
            remember_monitoring: self.remember_monitoring,
            image_capture: self.image_capture,
            error: self.error,
        }
    }
    pub fn snapshot(&self) -> Snapshot {
        Snapshot {
            status: self.status(),
            items: {
                let mut items = self.items.clone();
                // Newest explicit pin leads; unpin returns to unchanged copy-recency order.
                items.sort_by_key(|item| {
                    (
                        !item.pinned,
                        std::cmp::Reverse(if item.pinned { item.pin_order } else { 0 }),
                    )
                });
                items
            },
        }
    }
    fn live_undo(&self) -> Option<&Deletion> {
        self.undo
            .as_ref()
            .filter(|u| u.deadline > std::time::Instant::now())
    }
    pub fn dismiss_undo(&mut self, id: u64) {
        if self.undo.as_ref().is_some_and(|u| u.id == id) {
            self.undo = None;
            self.changed();
        }
    }
    pub fn changed(&mut self) {
        self.revision += 1;
    }
    pub fn disable(&mut self) {
        self.capture_epoch = self.capture_epoch.wrapping_add(1);
        self.enabled = false;
        self.items.clear();
        self.undo = None;
        self.error = None;
        self.skip_sequence = 0;
        self.changed();
    }
    fn bytes(&self) -> usize {
        self.items.iter().map(item_bytes).sum()
    }
    fn make_room(&mut self, bytes: usize) -> bool {
        self.make_room_for(bytes, bytes, 0)
    }
    fn text_bytes(&self) -> usize {
        self.items
            .iter()
            .filter(|i| i.image.is_none())
            .map(|i| i.text.len())
            .sum()
    }
    fn make_room_for(&mut self, bytes: usize, text_bytes: usize, thumbnail_bytes: usize) -> bool {
        let pinned: Vec<_> = self.items.iter().filter(|i| i.pinned).collect();
        if pinned
            .iter()
            .filter(|i| i.image.is_none())
            .map(|i| i.text.len())
            .sum::<usize>()
            + text_bytes
            > MAX_TEXT_HISTORY_BYTES
            || pinned
                .iter()
                .map(|i| i.image.as_ref().map_or(0, |m| m.thumbnail.len()))
                .sum::<usize>()
                + thumbnail_bytes
                > crate::clipboard_image::MAX_THUMBNAIL_CACHE_BYTES
            || pinned.len() >= MAX_ITEMS
            || pinned.iter().map(|i| item_bytes(i)).sum::<usize>() + bytes > MAX_HISTORY_BYTES
        {
            return false;
        }
        while self.items.len() >= MAX_ITEMS
            || self.bytes() + bytes > MAX_HISTORY_BYTES
            || self.text_bytes() + text_bytes > MAX_TEXT_HISTORY_BYTES
            || self
                .items
                .iter()
                .map(|i| i.image.as_ref().map_or(0, |m| m.thumbnail.len()))
                .sum::<usize>()
                + thumbnail_bytes
                > crate::clipboard_image::MAX_THUMBNAIL_CACHE_BYTES
        {
            let Some(at) = self.items.iter().rposition(|i| !i.pinned) else {
                return false;
            };
            self.items.remove(at);
        }
        true
    }
    pub fn capture(&mut self, text: String) {
        if !self.enabled {
            return;
        }
        if text.trim().is_empty() {
            return;
        }
        if text.len() > MAX_TEXT_BYTES {
            self.error = Some("Text exceeds the 32 KiB limit; it was not recorded.");
            self.changed();
            return;
        }
        self.next_recency += 1;
        if let Some(at) = self
            .items
            .iter()
            .position(|i| i.image.is_none() && i.text == text)
        {
            let mut item = self.items.remove(at);
            item.timestamp = crate::utils::get_now_ms().max(0) as u64;
            item.recency = self.next_recency;
            self.items.insert(0, item);
        } else {
            if !self.make_room(text.len()) {
                self.error = Some("History is full of pinned items. Unpin or delete an item.");
                self.changed();
                return;
            }
            self.next_id += 1;
            self.items.insert(
                0,
                Item {
                    id: self.next_id,
                    text,
                    timestamp: crate::utils::get_now_ms().max(0) as u64,
                    recency: self.next_recency,
                    image: None,
                    image_data: None,
                    pinned: false,
                    pin_order: 0,
                },
            );
        }
        self.error = None;
        self.changed();
    }
    pub fn update(
        &mut self,
        sequence: u32,
        read: impl FnOnce() -> Result<Option<String>, &'static str>,
    ) -> bool {
        if !self.enabled || sequence == self.skip_sequence {
            return false;
        }
        match read() {
            Ok(Some(text)) => {
                self.capture(text);
                false
            }
            Ok(None) => false,
            Err(reason) => {
                self.error = Some(reason);
                self.changed();
                reason == "Clipboard is busy. Copy again to retry."
            }
        }
    }
    pub fn copy(
        &self,
        id: u64,
        write: impl FnOnce(String) -> Result<(), &'static str>,
    ) -> Result<(), &'static str> {
        write(self.text(id)?)
    }
    pub fn text(&self, id: u64) -> Result<String, &'static str> {
        self.items
            .iter()
            .find(|i| i.id == id)
            .map(|i| i.text.clone())
            .ok_or("Item no longer exists.")
    }
    pub fn pin(&mut self, id: u64) -> Result<(), &'static str> {
        let item = self
            .items
            .iter_mut()
            .find(|i| i.id == id)
            .ok_or("Item no longer exists.")?;
        item.pinned = !item.pinned;
        if item.pinned {
            self.next_pin += 1;
            item.pin_order = self.next_pin;
        }
        self.changed();
        Ok(())
    }
    pub fn delete(&mut self, id: u64) -> Result<(), &'static str> {
        let at = self
            .items
            .iter()
            .position(|i| i.id == id)
            .ok_or("Item no longer exists.")?;
        let item = self.items.remove(at);
        debug_assert!(item_bytes(&item) <= crate::clipboard_image::MAX_UNDO_BYTES);
        self.undo = Some(Deletion {
            at,
            following: self.items.get(at).map(|i| i.id),
            item,
            id: self.revision + 1,
            deadline: std::time::Instant::now() + UNDO_DURATION,
        });
        self.changed();
        Ok(())
    }
    pub fn undo(&mut self, id: u64) -> Result<(), &'static str> {
        if self.live_undo().is_none_or(|u| u.id != id) {
            return Err("Undo expired or was replaced.");
        }
        let deletion = self.undo.take().ok_or("Nothing to undo.")?;
        let Deletion {
            at,
            following,
            item,
            ..
        } = deletion;
        let at = following
            .and_then(|id| self.items.iter().position(|i| i.id == id))
            .unwrap_or_else(|| {
                if following.is_none() {
                    self.items.len()
                } else {
                    at.min(self.items.len())
                }
            });
        if let Some(existing) = self.items.iter_mut().find(|i| same_item(i, &item)) {
            if !existing.pinned && item.pinned {
                existing.pin_order = item.pin_order;
            }
            existing.pinned |= item.pinned;
        } else if self.make_room_for(
            item_bytes(&item),
            if item.image.is_none() {
                item.text.len()
            } else {
                0
            },
            item.image.as_ref().map_or(0, |m| m.thumbnail.len()),
        ) {
            self.items.insert(at.min(self.items.len()), item);
        } else {
            self.undo = Some(Deletion {
                at,
                following,
                item,
                ..deletion
            });
            return Err("Unpin or delete an item before restoring this item.");
        }
        self.changed();
        Ok(())
    }
    pub fn clear(
        &mut self,
        confirmed: bool,
        revision: u64,
        stop: bool,
    ) -> Result<(), &'static str> {
        if !confirmed {
            return Err("Clearing requires confirmation.");
        }
        if revision != self.revision {
            return Err("History changed. Review and confirm again.");
        }
        if stop {
            self.disable();
        } else {
            self.capture_epoch = self.capture_epoch.wrapping_add(1);
            self.items.clear();
            self.undo = None;
            self.error = None;
            self.changed();
        }
        Ok(())
    }
}

fn item_bytes(i: &Item) -> usize {
    i.text.len()
        + i.image.as_ref().map_or(0, |info| info.thumbnail.len())
        + i.image_data.as_ref().map_or(0, |d| d.png.len())
}
fn same_item(a: &Item, b: &Item) -> bool {
    match (&a.image_data, &b.image_data) {
        (Some(a), Some(b)) => {
            a.info.width == b.info.width && a.info.height == b.info.height && a.png == b.png
        }
        (None, None) => a.text == b.text,
        _ => false,
    }
}
impl History {
    #[cfg(test)]
    pub fn capture_image(
        &mut self,
        rgba: Vec<u8>,
        width: u32,
        height: u32,
    ) -> Result<(), &'static str> {
        if !self.enabled || !self.image_capture {
            return Ok(());
        }
        let (data, info) = crate::clipboard_image::prepare(rgba, width, height)?;
        self.capture_prepared_image(data, info)
    }
    pub fn capture_prepared_image(
        &mut self,
        data: ImageData,
        info: ImageInfo,
    ) -> Result<(), &'static str> {
        if !self.enabled || !self.image_capture {
            return Ok(());
        }
        let width = info.width;
        let height = info.height;
        if data.png.len() > crate::clipboard_image::MAX_STORED_BYTES
            || info.thumbnail.len() > crate::clipboard_image::MAX_THUMBNAIL_BYTES
        {
            return Err("Image exceeds storage limits.");
        }
        self.next_recency += 1;
        if let Some(at) = self.items.iter().position(|i| {
            i.image_data.as_ref().is_some_and(|d| {
                d.info.width == width && d.info.height == height && d.png == data.png
            })
        }) {
            let mut item = self.items.remove(at);
            item.timestamp = crate::utils::get_now_ms().max(0) as u64;
            item.recency = self.next_recency;
            self.items.insert(0, item);
            self.changed();
            return Ok(());
        }
        if !self.make_room_for(
            data.png.len() + info.thumbnail.len() + format!("Image {width} × {height}").len(),
            0,
            info.thumbnail.len(),
        ) {
            return Err("History is full of pinned items.");
        }
        self.next_id += 1;
        self.items.insert(
            0,
            Item {
                id: self.next_id,
                text: format!("Image {width} × {height}"),
                timestamp: crate::utils::get_now_ms().max(0) as u64,
                recency: self.next_recency,
                pinned: false,
                pin_order: 0,
                image: Some(info.clone()),
                image_data: Some(data),
            },
        );
        self.error = None;
        self.changed();
        Ok(())
    }
    pub fn image_data(&self, id: u64) -> Result<ImageData, &'static str> {
        self.items
            .iter()
            .find(|i| i.id == id)
            .and_then(|i| i.image_data.clone())
            .ok_or("Image no longer exists.")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn history() -> History {
        History {
            enabled: true,
            ..History::default()
        }
    }
    #[test]
    fn default_and_disable_never_retain_history_or_undo() {
        let mut h = History::default();
        h.capture("private".into());
        assert!(h.items.is_empty());
        h.enabled = true;
        h.capture("private".into());
        h.delete(1).unwrap();
        h.disable();
        assert!(!h.enabled);
        assert!(h.items.is_empty());
        assert!(h.undo(h.status().undo_id.unwrap_or(0)).is_err());
        h.enabled = true;
        assert!(h.items.is_empty());
    }
    #[test]
    fn exact_dedup_retains_identity_and_pin_and_moves_to_recent() {
        let mut h = history();
        h.capture("مرحبا".into());
        h.pin(1).unwrap();
        h.capture("other".into());
        h.capture("مرحبا".into());
        assert_eq!(h.items.len(), 2);
        assert_eq!(h.items[0].id, 1);
        assert!(h.items[0].pinned);
        assert_eq!(h.text(1).unwrap(), "مرحبا");
        assert!(h.text(999).is_err());
    }
    #[test]
    fn size_count_and_memory_are_bounded_without_discarding_pins() {
        let mut h = history();
        h.capture("pinned".into());
        h.pin(1).unwrap();
        for i in 0..250 {
            h.capture(format!("{i}{}", "x".repeat(16000)));
        }
        assert!(h.items.len() <= MAX_ITEMS);
        assert!(h.bytes() <= MAX_HISTORY_BYTES);
        assert!(h.items.iter().any(|i| i.id == 1));
        let count = h.items.len();
        h.capture("x".repeat(MAX_TEXT_BYTES + 1));
        assert_eq!(h.items.len(), count);
        assert!(h.error.is_some());
        h.capture(" \n\t".into());
        assert_eq!(h.items.len(), count);
    }
    #[test]
    fn all_pinned_is_bounded_and_rejects_new_items() {
        let mut h = history();
        for i in 0..MAX_ITEMS {
            h.capture(i.to_string());
            h.pin((i + 1) as u64).unwrap();
        }
        h.capture("new".into());
        assert_eq!(h.items.len(), MAX_ITEMS);
        assert!(h.error.is_some());
    }
    #[test]
    fn undo_restores_position_text_pin_once_and_deduplicates_recapture() {
        let mut h = history();
        h.capture("a".into());
        h.pin(1).unwrap();
        h.capture("b".into());
        h.delete(1).unwrap();
        h.undo(h.status().undo_id.unwrap_or(0)).unwrap();
        assert_eq!(h.items[1].text, "a");
        assert!(h.items[1].pinned);
        assert!(h.undo(h.status().undo_id.unwrap_or(0)).is_err());
        h.delete(1).unwrap();
        h.capture("a".into());
        h.undo(h.status().undo_id.unwrap_or(0)).unwrap();
        assert_eq!(h.items.len(), 2);
        assert!(h.items[0].pinned);
    }
    #[test]
    fn later_delete_replaces_undo_clear_confirms_revision_and_stops_capture() {
        let mut h = history();
        h.capture("a".into());
        h.capture("b".into());
        h.delete(1).unwrap();
        h.delete(2).unwrap();
        h.undo(h.status().undo_id.unwrap_or(0)).unwrap();
        assert_eq!(h.items.len(), 1);
        assert_eq!(h.items[0].text, "b");
        assert!(h.clear(false, h.revision, true).is_err());
        assert!(h.clear(true, h.revision - 1, true).is_err());
        h.clear(true, h.revision, true).unwrap();
        h.capture("new".into());
        assert!(!h.enabled);
        assert!(h.items.is_empty());
        assert!(h.undo(h.status().undo_id.unwrap_or(0)).is_err());
    }
    #[test]
    fn production_read_gate_prevents_disabled_and_self_copy_reads() {
        let mut h = History::default();
        h.update(1, || panic!("disabled read"));
        h.enabled = true;
        h.skip_sequence = 2;
        h.update(2, || panic!("self-copy read"));
        h.update(3, || Ok(Some("fixture".into())));
        assert_eq!(h.items.len(), 1);
        h.disable();
        h.update(4, || panic!("late notification after disable"));
    }
    #[test]
    fn copy_uses_resolved_id_only_and_propagates_failure_without_history_changes() {
        let mut h = history();
        h.capture("exact\r\nمرحبا".into());
        let revision = h.revision;
        h.copy(1, |text| {
            assert_eq!(text, "exact\r\nمرحبا");
            Ok(())
        })
        .unwrap();
        assert!(h
            .copy(999, |_| panic!("unknown id must not write"))
            .is_err());
        assert!(h.copy(1, |_| Err("Clipboard busy")).is_err());
        assert_eq!(h.revision, revision);
    }
    #[test]
    fn pin_snapshot_groups_are_stable_and_unpin_restores_recency() {
        let mut h = history();
        for text in ["old", "middle", "new"] {
            h.capture(text.into());
        }
        h.pin(1).unwrap();
        assert_eq!(
            h.snapshot().items.iter().map(|i| i.id).collect::<Vec<_>>(),
            [1, 3, 2]
        );
        h.pin(2).unwrap();
        assert_eq!(
            h.snapshot().items.iter().map(|i| i.id).collect::<Vec<_>>(),
            [2, 1, 3]
        );
        h.pin(1).unwrap();
        assert_eq!(
            h.snapshot().items.iter().map(|i| i.id).collect::<Vec<_>>(),
            [2, 3, 1]
        );
        h.pin(2).unwrap();
        assert_eq!(
            h.snapshot().items.iter().map(|i| i.id).collect::<Vec<_>>(),
            [3, 2, 1]
        );
        h.pin(3).unwrap();
        h.pin(1).unwrap();
        assert_eq!(
            h.snapshot().items.iter().map(|i| i.id).collect::<Vec<_>>(),
            [1, 3, 2]
        );
        h.capture("new".into()); // Recopy does not implicitly reprioritize explicit pins.
        assert_eq!(
            h.snapshot().items.iter().map(|i| i.id).collect::<Vec<_>>(),
            [1, 3, 2]
        );
    }
    #[test]
    fn both_clear_modes_validate_and_preserve_or_stop_capture_explicitly() {
        for enabled in [false, true] {
            let mut h = history();
            h.capture("fixture".into());
            h.delete(1).unwrap();
            h.enabled = enabled;
            assert!(h.clear(false, h.revision, false).is_err());
            assert!(h.clear(true, h.revision - 1, false).is_err());
            h.clear(true, h.revision, false).unwrap();
            assert_eq!(h.enabled, enabled);
            assert!(!h.status().can_undo);
            h.capture("after clear".into());
            assert_eq!(h.items.len(), usize::from(enabled));
            h.clear(true, h.revision, true).unwrap();
            assert!(!h.enabled);
            h.update(30, || panic!("must not read after clear-and-stop"));
            assert!(h.items.is_empty());
        }
    }
    #[test]
    fn deletion_token_and_deadline_reject_stale_undo_and_dismissal() {
        let mut h = history();
        h.capture("a".into());
        h.capture("b".into());
        h.delete(1).unwrap();
        let old = h.status().undo_id.unwrap();
        h.delete(2).unwrap();
        let current = h.status().undo_id.unwrap();
        assert!(h.undo(old).is_err());
        h.dismiss_undo(old);
        assert_eq!(h.status().undo_id, Some(current));
        h.undo.as_mut().unwrap().deadline =
            std::time::Instant::now() - std::time::Duration::from_millis(1);
        assert!(!h.status().can_undo);
        assert!(h.undo(current).is_err());
        h.dismiss_undo(current);
        assert!(h.undo.is_none());
    }
    #[test]
    fn undo_after_a_new_capture_preserves_recency_and_pinned_identity() {
        let mut h = history();
        h.capture("old".into());
        h.pin(1).unwrap();
        h.capture("new".into());
        h.delete(1).unwrap();
        let token = h.status().undo_id.unwrap();
        h.capture("newest".into());
        h.undo(token).unwrap();
        assert_eq!(h.items.iter().map(|i| i.id).collect::<Vec<_>>(), [3, 2, 1]);
        assert_eq!(h.snapshot().items[0].id, 1);
        assert!(h.snapshot().items[0].pinned);
    }
}

#[cfg(test)]
mod frost_image_tests {
    use super::*;
    #[test]
    fn images_require_both_consents_and_reject_invalid_dimensions() {
        let mut h = History::default();
        h.capture_image(vec![0; 16], 2, 2).unwrap();
        assert_eq!(h.status().count, 0);
        h.enabled = true;
        h.capture_image(vec![0; 16], 2, 2).unwrap();
        assert_eq!(h.status().count, 0);
        h.image_capture = true;
        assert!(h.capture_image(vec![0; 4], 5000, 1).is_err());
        assert!(h.capture_image(vec![0; 4], 2, 2).is_err());
    }
    #[test]
    fn image_identity_pin_quality_and_undo_are_preserved() {
        let mut h = History::default();
        h.enabled = true;
        h.image_capture = true;
        let pixels = vec![10, 20, 30, 0, 40, 50, 60, 255];
        h.capture_image(pixels.clone(), 2, 1).unwrap();
        let id = h.snapshot().items[0].id;
        h.pin(id).unwrap();
        h.capture_image(pixels.clone(), 2, 1).unwrap();
        assert_eq!(h.status().count, 1);
        assert!(h.snapshot().items[0].pinned);
        assert_eq!(
            crate::clipboard_image::decode(&h.image_data(id).unwrap()).unwrap(),
            pixels
        );
        h.delete(id).unwrap();
        assert_eq!(h.status().count, 0);
        h.undo(h.status().undo_id.unwrap()).unwrap();
        assert_eq!(
            crate::clipboard_image::decode(&h.image_data(id).unwrap()).unwrap(),
            pixels
        );
        h.clear(true, h.revision, false).unwrap();
        assert!(h.image_data(id).is_err());
        assert!(!h.status().can_undo);
    }
    #[test]
    fn image_metadata_never_serializes_the_full_rgba_buffer() {
        let mut h = History::default();
        h.enabled = true;
        h.image_capture = true;
        h.capture_image(vec![1, 2, 3, 4], 1, 1).unwrap();
        let json = serde_json::to_string(&h.snapshot()).unwrap();
        assert!(json.contains("data:image/png;base64,"));
        assert!(!json.contains("rgba"));
        h.disable();
        assert_eq!(h.status().count, 0);
        assert!(h.items.is_empty());
    }
    #[test]
    fn mixed_history_is_bounded_and_keeps_text_budget() {
        let mut h = History::default();
        h.enabled = true;
        h.image_capture = true;
        for n in 0..MAX_ITEMS + 10 {
            h.capture(format!("{n}{}", "x".repeat(32700)));
        }
        assert!(h.text_bytes() <= MAX_TEXT_HISTORY_BYTES);
        for n in 0..MAX_ITEMS + 1 {
            h.capture_image(vec![n as u8, 2, 3, 255], 1, 1).unwrap();
        }
        assert!(h.items.len() <= MAX_ITEMS);
        assert!(h.bytes() <= MAX_HISTORY_BYTES);
    }
}

#[cfg(test)]
mod m76_memory_tests {
    use super::*;
    #[test]
    fn late_capture_is_rejected_after_clear_disable_or_consent_change() {
        let mut h = History {
            enabled: true,
            ..Default::default()
        };
        let epoch = h.capture_epoch;
        assert!(h.accepts_capture(epoch));
        h.clear(true, h.revision, false).unwrap();
        assert!(!h.accepts_capture(epoch));
        let epoch = h.capture_epoch;
        h.configure_images(false);
        assert!(!h.accepts_capture(epoch));
        let epoch = h.capture_epoch;
        h.disable();
        h.enabled = true;
        assert!(!h.accepts_capture(epoch));
    }
    #[test]
    fn stored_budget_eviction_pin_undo_and_cleanup() {
        let mut h = History {
            enabled: true,
            image_capture: true,
            ..Default::default()
        };
        for n in 0..5 {
            let (mut data, info) =
                crate::clipboard_image::prepare(vec![n, 2, 3, 255], 1, 1).unwrap();
            data.png = std::sync::Arc::new(vec![n; 24 * 1024 * 1024]);
            h.capture_prepared_image(data, info).unwrap();
            if n == 0 {
                h.pin(1).unwrap();
            }
        }
        assert!(h.bytes() <= MAX_HISTORY_BYTES);
        assert!(h.snapshot().items[0].pinned);
        assert_eq!(h.status().count, 3);
        h.delete(1).unwrap();
        assert!(h
            .undo
            .as_ref()
            .is_some_and(|u| item_bytes(&u.item) <= crate::clipboard_image::MAX_UNDO_BYTES));
        h.undo(h.status().undo_id.unwrap()).unwrap();
        assert!(h.snapshot().items[0].pinned);
        h.disable();
        assert!(h.items.is_empty() && h.undo.is_none());
    }
}
