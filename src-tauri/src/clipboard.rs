//! Session-only text history. Never serialize this model to a file or log it.
use serde::Serialize;
pub const MAX_ITEMS: usize = 100;
pub const MAX_TEXT_BYTES: usize = 32 * 1024;
pub const MAX_HISTORY_BYTES: usize = 1024 * 1024;

#[derive(Clone, Serialize)]
pub struct Item {
    pub id: u64,
    pub text: String,
    pub pinned: bool,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub enabled: bool,
    pub count: usize,
    pub revision: u64,
    pub can_undo: bool,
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
    undo: Option<(usize, Item)>,
    next_id: u64,
    pub skip_sequence: u32,
}
impl History {
    pub fn status(&self) -> Status {
        Status {
            enabled: self.enabled,
            count: self.items.len(),
            revision: self.revision,
            can_undo: self.undo.is_some(),
            error: self.error,
        }
    }
    pub fn snapshot(&self) -> Snapshot {
        Snapshot {
            status: self.status(),
            items: self.items.clone(),
        }
    }
    pub fn changed(&mut self) {
        self.revision += 1;
    }
    pub fn disable(&mut self) {
        self.enabled = false;
        self.items.clear();
        self.undo = None;
        self.error = None;
        self.skip_sequence = 0;
        self.changed();
    }
    fn bytes(&self) -> usize {
        self.items.iter().map(|i| i.text.len()).sum()
    }
    fn make_room(&mut self, bytes: usize) -> bool {
        let pinned: Vec<_> = self.items.iter().filter(|i| i.pinned).collect();
        if pinned.len() >= MAX_ITEMS
            || pinned.iter().map(|i| i.text.len()).sum::<usize>() + bytes > MAX_HISTORY_BYTES
        {
            return false;
        }
        while self.items.len() >= MAX_ITEMS || self.bytes() + bytes > MAX_HISTORY_BYTES {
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
        if let Some(at) = self.items.iter().position(|i| i.text == text) {
            let item = self.items.remove(at);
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
                    pinned: false,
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
        self.changed();
        Ok(())
    }
    pub fn delete(&mut self, id: u64) -> Result<(), &'static str> {
        let at = self
            .items
            .iter()
            .position(|i| i.id == id)
            .ok_or("Item no longer exists.")?;
        self.undo = Some((at, self.items.remove(at)));
        self.changed();
        Ok(())
    }
    pub fn undo(&mut self) -> Result<(), &'static str> {
        let (at, item) = self.undo.take().ok_or("Nothing to undo.")?;
        if let Some(existing) = self.items.iter_mut().find(|i| i.text == item.text) {
            existing.pinned |= item.pinned;
        } else if self.make_room(item.text.len()) {
            self.items.insert(at.min(self.items.len()), item);
        } else {
            self.undo = Some((at, item));
            return Err("Unpin or delete an item before restoring this item.");
        }
        self.changed();
        Ok(())
    }
    pub fn clear(&mut self, confirmed: bool, revision: u64) -> Result<(), &'static str> {
        if !confirmed {
            return Err("Clearing requires confirmation.");
        }
        if revision != self.revision {
            return Err("History changed. Review and confirm again.");
        }
        self.disable();
        Ok(())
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
        assert!(h.undo().is_err());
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
        h.undo().unwrap();
        assert_eq!(h.items[1].text, "a");
        assert!(h.items[1].pinned);
        assert!(h.undo().is_err());
        h.delete(1).unwrap();
        h.capture("a".into());
        h.undo().unwrap();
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
        h.undo().unwrap();
        assert_eq!(h.items.len(), 1);
        assert_eq!(h.items[0].text, "b");
        assert!(h.clear(false, h.revision).is_err());
        assert!(h.clear(true, h.revision - 1).is_err());
        h.clear(true, h.revision).unwrap();
        h.capture("new".into());
        assert!(!h.enabled);
        assert!(h.items.is_empty());
        assert!(h.undo().is_err());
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
}
