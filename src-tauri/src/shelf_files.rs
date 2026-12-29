//! Finds a Shelf file again after it was renamed or moved.
//!
//! The path comes first: many apps save by writing a new file in the old one's
//! place, and that is still the person's file. Only when nothing is there is
//! the NTFS file ID asked, which stays with a file as long as it is on the
//! same drive. A file is never opened for its contents, moved or changed.

use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::fs::OpenOptionsExt;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use windows::core::PCWSTR;
use windows::Win32::Foundation::HANDLE;
use windows::Win32::Storage::FileSystem::{
    ExtendedFileIdType, FileIdInfo, GetFileInformationByHandleEx, GetFinalPathNameByHandleW,
    GetVolumeInformationW, OpenFileById, FILE_FLAGS_AND_ATTRIBUTES, FILE_FLAG_BACKUP_SEMANTICS,
    FILE_ID_128, FILE_ID_DESCRIPTOR, FILE_ID_DESCRIPTOR_0, FILE_ID_INFO, FILE_NAME_NORMALIZED,
    FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE,
};

/// A drive that does not answer is not waited for longer than this.
const PATIENCE: Duration = Duration::from_secs(2);

/// One Shelf file as the frontend knows it.
#[derive(Clone, Debug, Deserialize)]
pub struct Known {
    pub path: String,
    /// The ID remembered when it was put on the Shelf.
    pub key: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Found {
    /// "here", "moved", "missing", or "unknown" when its drive did not answer.
    pub state: &'static str,
    /// Where it is now.
    pub path: String,
    pub key: Option<String>,
    /// Bytes, for a file that is there.
    pub size: Option<u64>,
}

fn open(path: &Path) -> Option<std::fs::File> {
    // No access rights at all: enough for the ID, and never in anyone's way.
    std::fs::OpenOptions::new()
        .access_mode(0)
        .share_mode(FILE_SHARE_READ.0 | FILE_SHARE_WRITE.0 | FILE_SHARE_DELETE.0)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0)
        .open(path)
        .ok()
}

/// "C:\" for a path on a lettered drive; network and other paths have none.
fn drive_root(path: &str) -> Option<String> {
    let path = path.strip_prefix(r"\\?\").unwrap_or(path).as_bytes();
    (path.len() >= 3 && path[0].is_ascii_alphabetic() && path[1] == b':' && path[2] == b'\\')
        .then(|| format!("{}:\\", path[0] as char))
}

/// FAT and exFAT renew their IDs, and network drives may not keep them.
fn keeps_ids(root: &str) -> bool {
    let root: Vec<u16> = OsStr::new(root).encode_wide().chain([0]).collect();
    let mut name = [0u16; 32];
    unsafe {
        GetVolumeInformationW(
            PCWSTR(root.as_ptr()),
            None,
            None,
            None,
            None,
            Some(&mut name),
        )
    }
    .is_ok_and(|_| {
        let name = String::from_utf16_lossy(&name);
        let name = name.trim_end_matches('\0');
        name == "NTFS" || name == "ReFS"
    })
}

pub fn key(path: &str) -> Option<String> {
    let root = drive_root(path)?;
    if !keeps_ids(&root) {
        return None;
    }
    let file = open(Path::new(path))?;
    let mut info = FILE_ID_INFO::default();
    unsafe {
        GetFileInformationByHandleEx(
            HANDLE(file.as_raw_handle()),
            FileIdInfo,
            &mut info as *mut _ as *mut _,
            std::mem::size_of::<FILE_ID_INFO>() as u32,
        )
    }
    .ok()?;
    Some(format!(
        "{:016x}{:032x}",
        info.VolumeSerialNumber,
        u128::from_le_bytes(info.FileId.Identifier)
    ))
}

fn path_of(key: &str, old_path: &str) -> Option<String> {
    if key.len() != 48 || !key.is_ascii() {
        return None;
    }
    let id = u128::from_str_radix(&key[16..], 16).ok()?;
    let root = drive_root(old_path)?;
    let volume = open(Path::new(&root))?;
    let descriptor = FILE_ID_DESCRIPTOR {
        dwSize: std::mem::size_of::<FILE_ID_DESCRIPTOR>() as u32,
        Type: ExtendedFileIdType,
        Anonymous: FILE_ID_DESCRIPTOR_0 {
            ExtendedFileId: FILE_ID_128 {
                Identifier: id.to_le_bytes(),
            },
        },
    };
    let handle = unsafe {
        OpenFileById(
            HANDLE(volume.as_raw_handle()),
            &descriptor,
            0,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            None,
            FILE_FLAGS_AND_ATTRIBUTES(FILE_FLAG_BACKUP_SEMANTICS.0),
        )
    }
    .ok()?;
    let handle = unsafe { OwnedHandle::from_raw_handle(handle.0) };
    let mut buffer = vec![0u16; 32_768];
    let length = unsafe {
        GetFinalPathNameByHandleW(
            HANDLE(handle.as_raw_handle()),
            &mut buffer,
            FILE_NAME_NORMALIZED,
        )
    } as usize;
    if length == 0 || length >= buffer.len() {
        return None;
    }
    let path = String::from_utf16_lossy(&buffer[..length]);
    let path = path.strip_prefix(r"\\?\").unwrap_or(&path).to_string();
    // Another drive may have the letter now; a deleted file is in the bin.
    (self::key(&path).as_deref() == Some(key) && !path.to_lowercase().contains(r":\$recycle.bin\"))
        .then_some(path)
}

pub fn locate(known: &Known) -> Found {
    let found = |state, path: String, key| Found {
        state,
        size: std::fs::metadata(&path)
            .ok()
            .filter(|meta| meta.is_file())
            .map(|meta| meta.len()),
        path,
        key,
    };
    if Path::new(&known.path).symlink_metadata().is_ok() {
        return found("here", known.path.clone(), key(&known.path));
    }
    match known
        .key
        .as_deref()
        .and_then(|key| path_of(key, &known.path))
    {
        Some(path) => found("moved", path, known.key.clone()),
        None => found("missing", known.path.clone(), known.key.clone()),
    }
}

/// Looks for every file at once, so one sleeping drive only holds up its own.
pub async fn locate_all(files: Vec<Known>) -> Vec<Found> {
    let searches: Vec<_> = files
        .into_iter()
        .map(|known| {
            let search = known.clone();
            let task = tauri::async_runtime::spawn_blocking(move || locate(&search));
            (known, task)
        })
        .collect();
    let deadline = tokio::time::Instant::now() + PATIENCE;
    let mut all = Vec::with_capacity(searches.len());
    for (known, task) in searches {
        all.push(match tokio::time::timeout_at(deadline, task).await {
            Ok(Ok(found)) => found,
            _ => Found {
                state: "unknown",
                path: known.path,
                key: known.key,
                size: None,
            },
        });
    }
    all
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Self {
            let path =
                std::env::temp_dir().join(format!("bloom-shelf-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&path);
            fs::create_dir_all(&path).unwrap();
            // The runner's temp folder may be a short 8.3 name.
            let path = fs::canonicalize(path).unwrap();
            Self(PathBuf::from(
                path.to_str().unwrap().trim_start_matches(r"\\?\"),
            ))
        }
        fn file(&self, name: &str, text: &str) -> String {
            let path = self.0.join(name);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, text).unwrap();
            path.to_str().unwrap().into()
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_renamed_or_moved_file_is_followed_and_a_deleted_one_is_missing() {
        let folder = Folder::new("follow");
        let path = folder.file("شعار.psd", "one");
        let key = key(&path);
        assert!(key.is_some(), "this drive keeps no file IDs");
        let known = Known {
            path: path.clone(),
            key,
        };
        assert_eq!(locate(&known).state, "here");

        let moved = folder.0.join("inner").join("logo final.psd");
        fs::create_dir_all(moved.parent().unwrap()).unwrap();
        fs::rename(&path, &moved).unwrap();
        let found = locate(&known);
        assert_eq!(
            (found.state, found.path.as_str()),
            ("moved", moved.to_str().unwrap())
        );

        // Something new at the old path is what the person sees there.
        folder.file("شعار.psd", "saved again");
        let found = locate(&known);
        assert_eq!((found.state, found.path.as_str()), ("here", path.as_str()));
        assert_ne!(found.key, known.key);

        fs::remove_file(&path).unwrap();
        fs::remove_file(&moved).unwrap();
        assert_eq!(locate(&known).state, "missing");
    }

    #[test]
    fn a_bad_key_or_a_network_path_is_only_missing() {
        for (path, key) in [
            (r"C:\bloom-no-such-file", Some("zz")),
            (r"C:\bloom-no-such-file", None),
            (
                r"C:\bloom-no-such-file",
                Some("0123456789abcdef0123456789abcdef0123456789abcdef"),
            ),
            (
                r"relative.txt",
                Some("0123456789abcdef0123456789abcdef0123456789abcdef"),
            ),
        ] {
            let known = Known {
                path: path.into(),
                key: key.map(Into::into),
            };
            assert_eq!(locate(&known).state, "missing");
        }
        assert_eq!(drive_root(r"\\server\share\a"), None);
        assert_eq!(drive_root(r"\\?\e:\a").as_deref(), Some(r"e:\"));
    }

    /// The same shell objects the drag plugin builds, dropped on a real folder.
    #[test]
    fn several_files_dragged_into_a_folder_are_copied_and_never_moved() {
        use windows::Win32::Foundation::POINTL;
        use windows::Win32::System::Com::IDataObject;
        use windows::Win32::System::Ole::{
            IDropTarget, OleInitialize, OleUninitialize, DROPEFFECT, DROPEFFECT_COPY,
        };
        use windows::Win32::System::SystemServices::{MK_LBUTTON, MODIFIERKEYS_FLAGS};
        use windows::Win32::UI::Shell::{
            BHID_DataObject, BHID_SFUIObject, ILCreateFromPathW, ILFree, IShellItem,
            SHCreateItemFromParsingName, SHCreateShellItemArrayFromIDLists,
        };
        use windows::Win32::UI::WindowsAndMessaging::{
            DispatchMessageW, PeekMessageW, MSG, PM_REMOVE,
        };

        let folder = Folder::new("copy");
        // Different folders, as a Shelf holds them.
        let files = [
            folder.file(r"a\one.txt", "1"),
            folder.file(r"b\two.txt", "2"),
            folder.file(r"b\صورة.txt", "3"),
        ];
        let target = folder.0.join("target");
        fs::create_dir_all(&target).unwrap();
        let wide = |path: &str| -> Vec<u16> { path.encode_utf16().chain([0]).collect() };

        std::thread::spawn(move || unsafe {
            OleInitialize(None).unwrap();
            {
                let ids: Vec<_> = files
                    .iter()
                    .map(|path| ILCreateFromPathW(PCWSTR(wide(path).as_ptr())).cast_const())
                    .collect();
                let array = SHCreateShellItemArrayFromIDLists(&ids).unwrap();
                let data: IDataObject = array.BindToHandler(None, &BHID_DataObject).unwrap();
                let item: IShellItem = SHCreateItemFromParsingName(
                    PCWSTR(wide(target.to_str().unwrap()).as_ptr()),
                    None,
                )
                .unwrap();
                let drop: IDropTarget = item.BindToHandler(None, &BHID_SFUIObject).unwrap();
                // Only copying is offered, as the plugin does by default.
                let point = POINTL { x: 0, y: 0 };
                let mut effect = DROPEFFECT_COPY;
                drop.DragEnter(&data, MK_LBUTTON, point, &mut effect)
                    .unwrap();
                assert_eq!(effect, DROPEFFECT_COPY);
                let mut effect = DROPEFFECT_COPY;
                drop.DragOver(MK_LBUTTON, point, &mut effect).unwrap();
                assert_eq!(effect, DROPEFFECT_COPY);
                let mut effect: DROPEFFECT = DROPEFFECT_COPY;
                drop.Drop(&data, MODIFIERKEYS_FLAGS(0), point, &mut effect)
                    .unwrap();
                let names = ["one.txt", "two.txt", "صورة.txt"];
                for _ in 0..200 {
                    let mut message = MSG::default();
                    while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
                        DispatchMessageW(&message);
                    }
                    if names.iter().all(|name| target.join(name).exists()) {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(25));
                }
                for (name, original) in names.iter().zip(&files) {
                    assert!(target.join(name).exists(), "{name} did not arrive");
                    assert!(Path::new(original).exists(), "{name} left its folder");
                }
                for id in ids {
                    ILFree(Some(id));
                }
            }
            OleUninitialize();
        })
        .join()
        .unwrap();
    }
}
