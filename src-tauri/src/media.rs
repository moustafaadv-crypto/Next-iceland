//! What is playing, and which app answers the Notch's buttons.
//!
//! Windows has a "current" media session of its own, which need not be the one
//! on the Notch. Every command therefore names the app it was pressed for.

use std::time::{SystemTime, UNIX_EPOCH};

use base64::{engine::general_purpose, Engine as _};
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session,
    GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionMediaProperties as Properties,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as PlaybackStatus,
};
use windows::Storage::Streams::DataReader;

use crate::types::{MediaAction, MediaInfo};

/// A cover larger than this is not worth sending to the Notch.
const MAX_ART_BYTES: usize = 8 << 20;
/// How long the last song stays while its player has no title or no session,
/// which is how many players change songs.
const GAP_MS: i64 = 2500;
/// How long a cover or a timeline that is still the last song's is doubted.
const SETTLE_MS: i64 = 5000;

#[derive(Clone, Debug, PartialEq, Eq)]
struct Player {
    source: String,
    playing: bool,
}

/// Decides which player the Notch shows.
#[derive(Default)]
struct Choice {
    shown: Option<String>,
    /// The person switched to `shown`; it stays until another player starts.
    picked: bool,
    before: Vec<Player>,
}

impl Choice {
    /// Order to try the players in, best first; one without a title is passed over.
    fn order(&mut self, players: &[Player]) -> Vec<usize> {
        let started = |player: &Player| {
            player.playing
                && !self
                    .before
                    .iter()
                    .any(|then| then.source == player.source && then.playing)
        };
        let shown = |player: &Player| self.shown.as_deref() == Some(player.source.as_str());
        if players.iter().any(|p| started(p) && !shown(p)) || !players.iter().any(shown) {
            self.picked = false;
        }
        let rank = |player: &Player| {
            if self.picked && shown(player) {
                0
            } else if shown(player) && player.playing {
                1
            } else if player.playing {
                2
            } else if shown(player) {
                3
            } else {
                4
            }
        };
        let mut order: Vec<usize> = (0..players.len()).collect();
        order.sort_by_key(|index| rank(&players[*index]));
        self.before = players.to_vec();
        order
    }

    fn switch(&mut self, players: &[Player]) {
        if players.is_empty() {
            return;
        }
        let at = players
            .iter()
            .position(|p| self.shown.as_deref() == Some(p.source.as_str()));
        let next = at.map_or(0, |index| (index + 1) % players.len());
        self.shown = Some(players[next].source.clone());
        self.picked = true;
        self.before = players.to_vec();
    }
}

/// The moment between two songs of the player shown.
#[derive(Default)]
struct Gap {
    since: Option<i64>,
    /// Players already playing when it began; none of them is new.
    playing: Vec<String>,
}

impl Gap {
    /// Whether the last song stays instead of `next`, or of nothing. `before`
    /// is how the players were one look earlier.
    fn holds(
        &mut self,
        next: Option<&str>,
        before: &[Player],
        players: &[Player],
        now: i64,
    ) -> bool {
        let since = *self.since.get_or_insert_with(|| {
            let playing = before.iter().filter(|player| player.playing);
            self.playing = playing.map(|player| player.source.clone()).collect();
            now
        });
        let playing = |source: &str| players.iter().any(|p| p.playing && p.source == source);
        self.playing.retain(|source| playing(source));
        let started =
            next.is_some_and(|next| playing(next) && !self.playing.iter().any(|old| old == next));
        !started && (0..GAP_MS).contains(&(now - since))
    }

    fn end(&mut self) {
        self.since = None;
    }
}

/// Position, duration and time of a report, with the player it came from.
type Report = (String, i64, i64, i64);

/// A new title can arrive before its own cover and timeline. What is still the
/// same as the last song's is then not taken for the new one's.
#[derive(Default)]
struct Turn {
    at: i64,
    cover: Option<String>,
    report: Option<Report>,
    last: Option<Report>,
}

impl Turn {
    fn start(&mut self, cover: Option<String>, now: i64) {
        self.at = now;
        self.cover = cover;
        self.last = self.report.take();
    }

    /// Whether this cover can be kept without reading it again.
    fn cover_is_new(&self, cover: &str, now: i64) -> bool {
        now - self.at >= SETTLE_MS || self.cover.as_deref() != Some(cover)
    }

    fn timeline_is_new(&mut self, report: Report, now: i64) -> bool {
        let new = now - self.at >= SETTLE_MS || self.last.as_ref() != Some(&report);
        if new {
            self.last = None;
        }
        self.report = Some(report);
        new
    }
}

/// When the reported position was true. Players report it only now and then,
/// and some do not renew it when they resume.
#[derive(Default)]
struct Clock {
    reported: Option<(String, i64, i64)>,
    playing: bool,
    at: i64,
}

impl Clock {
    fn anchor(
        &mut self,
        source: &str,
        position: i64,
        updated: i64,
        playing: bool,
        now: i64,
    ) -> i64 {
        let report = (source.to_string(), position, updated);
        let same = self.reported.as_ref() == Some(&report);
        if !same {
            // Some players leave this empty or in another epoch.
            let sane = updated > now - 24 * 3_600_000 && updated <= now;
            self.at = if sane && playing { updated } else { now };
        } else if playing && !self.playing {
            self.at = now;
        }
        self.reported = Some(report);
        self.playing = playing;
        self.at
    }
}

#[derive(Clone, PartialEq)]
struct Track {
    source: String,
    title: String,
    artist: String,
}

#[derive(Default)]
pub struct MediaState {
    choice: Choice,
    clock: Clock,
    gap: Gap,
    turn: Turn,
    art: Option<(Track, Option<String>)>,
    sent: Option<MediaInfo>,
}

impl MediaState {
    pub fn act(&mut self, manager: &Manager, source: &str, action: MediaAction) {
        if matches!(action, MediaAction::SwitchSource) {
            let players: Vec<Player> = players(manager).into_iter().map(|(p, _)| p).collect();
            self.choice.switch(&players);
            return;
        }
        let session = if source.is_empty() {
            manager.GetCurrentSession().ok()
        } else {
            // Its app may have closed; another one must not answer for it.
            players(manager)
                .into_iter()
                .find(|(player, _)| player.source == source)
                .map(|(_, session)| session)
        };
        let Some(session) = session else { return };
        let _ = match action {
            MediaAction::PlayPause => session.TryTogglePlayPauseAsync().map(|_| ()),
            MediaAction::Next => session.TrySkipNextAsync().map(|_| ()),
            MediaAction::Previous => session.TrySkipPreviousAsync().map(|_| ()),
            MediaAction::Seek(ms) => session
                .TryChangePlaybackPositionAsync(ms.max(0) * 10_000)
                .map(|_| ()),
            MediaAction::SwitchSource => Ok(()),
        };
    }

    /// The next update for the Notch, or `None` when nothing changed. `force`
    /// repeats it after a command, which the Notch had answered in advance.
    pub fn update(&mut self, manager: Option<&Manager>, force: bool) -> Option<MediaInfo> {
        let info = manager.and_then(|m| self.read(m)).unwrap_or_default();
        let changed = self.sent.as_ref().is_none_or(|sent| differs(sent, &info));
        if !changed && !force {
            return None;
        }
        self.sent = Some(info.clone());
        Some(info)
    }

    fn read(&mut self, manager: &Manager) -> Option<MediaInfo> {
        let found = players(manager);
        let list: Vec<Player> = found.iter().map(|(player, _)| player.clone()).collect();
        let mut untitled = 0;
        let now = now_ms();
        let before = self.choice.before.clone();
        let picked = self.choice.picked;
        for index in self.choice.order(&list) {
            let (player, session) = &found[index];
            let props = session
                .TryGetMediaPropertiesAsync()
                .and_then(|op| op.get())
                .ok();
            let title = props
                .as_ref()
                .and_then(|p| p.Title().ok())
                .unwrap_or_default()
                .to_string();
            let Some(props) = props.filter(|_| !title.is_empty()) else {
                untitled += 1;
                continue;
            };
            if self.choice.shown.as_deref() != Some(player.source.as_str()) {
                if let Some(last) = self.held(Some(&player.source), &before, &list, now) {
                    self.choice.picked = picked;
                    return Some(last);
                }
                self.choice.shown = Some(player.source.clone());
                self.choice.picked = false;
            }
            self.gap.end();
            let track = Track {
                source: player.source.clone(),
                title,
                artist: props.Artist().unwrap_or_default().to_string(),
            };
            // The artist can follow the title, so only the title starts a song.
            let same_song = self
                .art
                .as_ref()
                .is_some_and(|(last, _)| last.source == track.source && last.title == track.title);
            if !same_song {
                let cover = self.art.take().and_then(|(_, art)| art);
                self.turn.start(cover, now);
            }
            // A cover can arrive a moment after its title, so none is not kept.
            let kept = match &self.art {
                Some((last, Some(art))) if *last == track => Some(art.clone()),
                _ => None,
            };
            let art = match kept {
                Some(art) if self.turn.cover_is_new(&art, now) => Some(art),
                kept => artwork(&props).or(kept),
            };
            self.art = Some((track.clone(), art.clone()));
            let mut time = timeline(session);
            let report = (
                track.source.clone(),
                time.position,
                time.duration,
                time.updated,
            );
            if !self.turn.timeline_is_new(report, now) {
                time.position = 0;
                time.duration = 0;
                time.updated = 0;
            }
            let at = self.clock.anchor(
                &player.source,
                time.position,
                time.updated,
                player.playing,
                now_ms(),
            );
            return Some(MediaInfo {
                title: track.title,
                artist: track.artist,
                is_playing: player.playing,
                has_media: true,
                artwork: art.map(|art| vec![art]),
                position_ms: time.position,
                duration_ms: time.duration,
                seek_enabled: time.seekable,
                position_updated_at: at.max(0) as u64,
                source_name: source_name(&player.source),
                source: track.source,
                source_count: (found.len() - untitled) as u32,
            });
        }
        let last = self.held(None, &before, &list, now)?;
        self.choice.picked = picked;
        Some(last)
    }

    /// The last song, while its player is only between two of them.
    fn held(
        &mut self,
        next: Option<&str>,
        before: &[Player],
        players: &[Player],
        now: i64,
    ) -> Option<MediaInfo> {
        let last = self.sent.as_ref().filter(|sent| {
            sent.has_media && self.choice.shown.as_deref() == Some(sent.source.as_str())
        })?;
        self.gap
            .holds(next, before, players, now)
            .then(|| last.clone())
    }
}

/// A position moving along by itself is not news: the Notch counts it.
fn differs(sent: &MediaInfo, now: &MediaInfo) -> bool {
    let start = |info: &MediaInfo| info.position_updated_at as i64 - info.position_ms;
    let moved = if now.is_playing {
        (start(sent) - start(now)).abs() > 1000
    } else {
        (sent.position_ms - now.position_ms).abs() > 1000
    };
    moved
        || sent.title != now.title
        || sent.artist != now.artist
        || sent.is_playing != now.is_playing
        || sent.has_media != now.has_media
        || sent.artwork != now.artwork
        || sent.duration_ms != now.duration_ms
        || sent.seek_enabled != now.seek_enabled
        || sent.source != now.source
        || sent.source_name != now.source_name
        || sent.source_count != now.source_count
}

fn players(manager: &Manager) -> Vec<(Player, Session)> {
    let Ok(sessions) = manager.GetSessions() else {
        return Vec::new();
    };
    (0..sessions.Size().unwrap_or(0))
        .filter_map(|index| {
            let session = sessions.GetAt(index).ok()?;
            let source = session.SourceAppUserModelId().ok()?.to_string();
            let playing = session
                .GetPlaybackInfo()
                .and_then(|info| info.PlaybackStatus())
                .is_ok_and(|status| status == PlaybackStatus::Playing);
            Some((Player { source, playing }, session))
        })
        .collect()
}

struct Timeline {
    position: i64,
    duration: i64,
    updated: i64,
    seekable: bool,
}

fn timeline(session: &Session) -> Timeline {
    let mut time = Timeline {
        position: 0,
        duration: 0,
        updated: 0,
        seekable: session
            .GetPlaybackInfo()
            .and_then(|info| info.Controls())
            .and_then(|controls| controls.IsPlaybackPositionEnabled())
            .unwrap_or(false),
    };
    if let Ok(line) = session.GetTimelineProperties() {
        let ms = |span: windows::core::Result<windows::Foundation::TimeSpan>| {
            span.map_or(0, |span| span.Duration / 10_000)
        };
        time.position = ms(line.Position());
        time.duration = (ms(line.EndTime()) - ms(line.StartTime())).max(0);
        time.updated = line
            .LastUpdatedTime()
            .map_or(0, |at| unix_ms(at.UniversalTime));
    }
    time
}

/// Windows counts 100 ns since 1601.
fn unix_ms(ticks: i64) -> i64 {
    ticks / 10_000 - 11_644_473_600_000
}
fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_millis() as i64)
}

fn artwork(props: &Properties) -> Option<String> {
    let stream = props.Thumbnail().ok()?.OpenReadAsync().ok()?.get().ok()?;
    let kind = stream.ContentType().ok()?.to_string();
    let kind = kind.split(',').next().unwrap_or_default().trim();
    let kind = if kind.is_empty() { "image/jpeg" } else { kind };
    let reader = DataReader::CreateDataReader(&stream).ok()?;
    let mut bytes = Vec::new();
    loop {
        let loaded = reader.LoadAsync(65536).ok()?.get().ok()?;
        if loaded == 0 {
            break;
        }
        let mut chunk = vec![0u8; loaded as usize];
        reader.ReadBytes(&mut chunk).ok()?;
        bytes.extend_from_slice(&chunk);
        if bytes.len() > MAX_ART_BYTES {
            return None;
        }
    }
    (!bytes.is_empty()).then(|| {
        format!(
            "data:{kind};base64,{}",
            general_purpose::STANDARD.encode(bytes)
        )
    })
}

/// "Spotify.exe" and "SpotifyAB.SpotifyMusic_x!Spotify" both name an app.
fn source_name(source: &str) -> String {
    crate::commands::installed_app_name(source).unwrap_or_else(|| readable_source(source))
}
fn readable_source(source: &str) -> String {
    let lower = source.to_lowercase();
    // Firefox reports a hash of its folder instead of a name.
    if source.len() == 16 && source.bytes().all(|b| b.is_ascii_hexdigit()) {
        return "Firefox".into();
    }
    if lower.starts_with("msedge") {
        return "Microsoft Edge".into();
    }
    let app = source.rsplit(['!', '\\']).next().unwrap_or(source);
    let app = match app.to_lowercase().strip_suffix(".exe") {
        Some(stem) => &app[..stem.len()],
        None => app.split('.').next().unwrap_or(app),
    };
    let mut letters = app.chars();
    letters
        .next()
        .map(|first| first.to_uppercase().chain(letters).collect())
        .unwrap_or_default()
}

/// Executable names, without ".exe", whose window belongs to this player.
pub fn process_names(source: &str) -> Vec<String> {
    let lower = source.to_lowercase();
    let mut names = Vec::new();
    if source.len() == 16 && source.bytes().all(|b| b.is_ascii_hexdigit()) {
        names.push("firefox".to_string());
    }
    let last = lower.rsplit(['!', '\\']).next().unwrap_or(&lower);
    for name in [
        last.strip_suffix(".exe").unwrap_or(last),
        last.split('.').next().unwrap_or(last),
        lower.split(['.', '!']).next().unwrap_or(&lower),
    ] {
        if !name.is_empty() && !names.iter().any(|known| known == name) {
            names.push(name.to_string());
        }
    }
    names
}

#[cfg(test)]
mod tests {
    use super::*;

    fn player(source: &str, playing: bool) -> Player {
        Player {
            source: source.into(),
            playing,
        }
    }
    /// The player shown after one look, as `read` settles it.
    fn look(choice: &mut Choice, players: &[Player]) -> String {
        let first = choice.order(players)[0];
        let source = players[first].source.clone();
        if choice.shown.as_deref() != Some(source.as_str()) {
            choice.shown = Some(source.clone());
            choice.picked = false;
        }
        source
    }

    #[test]
    fn a_paused_song_stays_until_its_app_closes_or_another_plays() {
        let mut choice = Choice::default();
        assert_eq!(
            look(&mut choice, &[player("a", true), player("b", false)]),
            "a"
        );
        assert_eq!(
            look(&mut choice, &[player("b", false), player("a", false)]),
            "a"
        );
        assert_eq!(
            look(&mut choice, &[player("b", true), player("a", false)]),
            "b"
        );
        assert_eq!(look(&mut choice, &[player("a", false)]), "a");
        assert!(choice.order(&[]).is_empty());
    }

    #[test]
    fn the_playing_song_shown_is_not_replaced_by_another_one_playing() {
        let mut choice = Choice::default();
        look(&mut choice, &[player("b", true)]);
        assert_eq!(
            look(&mut choice, &[player("a", true), player("b", true)]),
            "b"
        );
    }

    #[test]
    fn a_player_switched_to_stays_while_paused_until_another_one_starts() {
        let mut choice = Choice::default();
        let playing = [player("a", true), player("b", false)];
        assert_eq!(look(&mut choice, &playing), "a");
        choice.switch(&playing);
        assert_eq!(look(&mut choice, &playing), "b");
        assert_eq!(
            look(&mut choice, &[player("a", false), player("b", false)]),
            "b"
        );
        assert_eq!(look(&mut choice, &playing), "a");
        choice.switch(&playing);
        choice.switch(&playing);
        assert_eq!(look(&mut choice, &playing), "a");
    }

    #[test]
    fn a_song_stays_while_its_player_is_between_two() {
        let (on, off) = ([player("a", true)], [player("a", false)]);
        let mut gap = Gap::default();
        assert!(gap.holds(None, &on, &off, 1000));
        assert!(gap.holds(None, &off, &[], 1000 + GAP_MS - 1));
        assert!(!gap.holds(None, &[], &[], 1000 + GAP_MS));
        assert!(!gap.holds(None, &[], &[], 1000 + 9 * GAP_MS));
        // Its next song is a gap of its own.
        gap.end();
        assert!(gap.holds(None, &on, &[], 1000 + 10 * GAP_MS));
    }

    #[test]
    fn only_a_player_that_starts_ends_the_wait() {
        // Paused, then started: at once.
        let mut gap = Gap::default();
        let paused = [player("a", true), player("b", false)];
        assert!(gap.holds(Some("b"), &paused, &[player("b", false)], 0));
        assert!(!gap.holds(Some("b"), &[], &[player("b", true)], 300));
        // Started in the very look that lost the title.
        let mut gap = Gap::default();
        assert!(!gap.holds(Some("b"), &paused, &[player("b", true)], 0));
        // Playing all along: not new, until the wait ends.
        let mut gap = Gap::default();
        let both = [player("a", true), player("b", true)];
        assert!(gap.holds(Some("b"), &both, &[player("b", true)], 0));
        assert!(gap.holds(Some("b"), &[], &[player("b", true)], 300));
        assert!(!gap.holds(Some("b"), &[], &[player("b", true)], GAP_MS));
        // Stopped and started again during it.
        let mut gap = Gap::default();
        assert!(gap.holds(Some("b"), &both, &[player("b", true)], 0));
        assert!(gap.holds(Some("b"), &[], &[player("b", false)], 300));
        assert!(!gap.holds(Some("b"), &[], &[player("b", true)], 600));
    }

    #[test]
    fn a_new_song_does_not_take_the_last_ones_cover_or_position() {
        let report = |position, updated| ("a".to_string(), position, 200_000, updated);
        let mut turn = Turn::default();
        turn.start(None, 10_000);
        assert!(turn.cover_is_new("one", 10_000));
        assert!(turn.timeline_is_new(report(190_000, 5), 10_000));

        turn.start(Some("one".into()), 20_000);
        assert!(!turn.cover_is_new("one", 20_000));
        assert!(!turn.timeline_is_new(report(190_000, 5), 20_000));
        assert!(!turn.timeline_is_new(report(190_000, 5), 20_500));
        assert!(turn.cover_is_new("two", 21_000));
        assert!(turn.timeline_is_new(report(0, 6), 21_000));
        // Once its own arrived, the same report again is still its own.
        assert!(turn.timeline_is_new(report(0, 6), 21_500));

        // Two songs of one album, or a player that reports only once.
        turn.start(Some("one".into()), 30_000);
        assert!(turn.cover_is_new("one", 30_000 + SETTLE_MS));
        assert!(turn.timeline_is_new(report(0, 6), 30_000 + SETTLE_MS));
    }

    #[test]
    fn a_position_is_counted_from_when_it_was_true() {
        let day = 24 * 3_600_000;
        let now = 100 * day;
        let mut clock = Clock::default();
        // Reported 1.5 s ago, then the same report again.
        assert_eq!(clock.anchor("a", 5, now - 1500, true, now), now - 1500);
        assert_eq!(
            clock.anchor("a", 5, now - 1500, true, now + 2000),
            now - 1500
        );
        // Paused a long time and resumed without a new report: not counted.
        clock.anchor("a", 5, now - 1500, false, now + 4000);
        assert_eq!(
            clock.anchor("a", 5, now - 1500, true, now + 90_000),
            now + 90_000
        );
        // No usable time of its own.
        for updated in [0, now + day] {
            let mut clock = Clock::default();
            assert_eq!(clock.anchor("a", 5, updated, true, now), now);
            assert_eq!(clock.anchor("a", 5, updated, true, now + 2000), now);
        }
    }

    #[test]
    fn a_song_playing_along_is_not_news_and_a_jump_is() {
        let at = |position_ms, position_updated_at| MediaInfo {
            title: "t".into(),
            has_media: true,
            is_playing: true,
            position_ms,
            position_updated_at,
            ..Default::default()
        };
        assert!(!differs(&at(1000, 50_000), &at(9000, 58_100)));
        assert!(differs(&at(1000, 50_000), &at(90_000, 58_000)));
        let other = MediaInfo {
            source: "b".into(),
            ..at(1000, 50_000)
        };
        assert!(differs(&at(1000, 50_000), &other));
    }

    #[test]
    fn sources_have_readable_names_and_find_their_windows() {
        for (source, name, process) in [
            ("Spotify.exe", "Spotify", "spotify"),
            (
                "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify",
                "Spotify",
                "spotify",
            ),
            ("Chrome", "Chrome", "chrome"),
            ("Chrome._crx_abc", "Chrome", "chrome"),
            ("MSEdge", "Microsoft Edge", "msedge"),
            ("308046B0AF4A39CB", "Firefox", "firefox"),
            ("C:\\Apps\\vlc.exe", "Vlc", "vlc"),
        ] {
            assert_eq!(readable_source(source), name);
            assert!(
                process_names(source).contains(&process.to_string()),
                "{source}"
            );
        }
    }
}
