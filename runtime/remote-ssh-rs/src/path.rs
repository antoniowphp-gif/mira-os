//! Remote path guard.
//!
//! Every filesystem or shell operation in this crate accepts a `RemotePath`,
//! never a raw string. The type can only be constructed from an absolute POSIX
//! path, and this crate never links `std::fs`: a path that names a file on the
//! VPS can never be passed to a local filesystem API by accident.

use thiserror::Error;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct RemotePath(String);

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum RemotePathError {
    #[error(
        "Remote path must be absolute (got \"{0}\"). A relative path would resolve on the local machine, not the host."
    )]
    NotAbsolute(String),
    #[error("Remote path must not start with \"//\" (got \"{0}\").")]
    DoubleSlash(String),
    #[error("Remote path must not contain NUL bytes.")]
    NulByte,
}

impl RemotePath {
    pub fn parse(raw: &str) -> Result<Self, RemotePathError> {
        if raw.contains('\0') {
            return Err(RemotePathError::NulByte);
        }
        if !raw.starts_with('/') {
            return Err(RemotePathError::NotAbsolute(raw.to_string()));
        }
        if raw.starts_with("//") {
            return Err(RemotePathError::DoubleSlash(raw.to_string()));
        }
        Ok(Self(raw.to_string()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl std::fmt::Display for RemotePath {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_absolute_posix_paths() {
        assert_eq!(RemotePath::parse("/").unwrap().as_str(), "/");
        assert_eq!(
            RemotePath::parse("/home2/hostclube/public_html")
                .unwrap()
                .as_str(),
            "/home2/hostclube/public_html"
        );
        assert_eq!(
            RemotePath::parse("/tmp/a file with spaces.txt")
                .unwrap()
                .as_str(),
            "/tmp/a file with spaces.txt"
        );
    }

    #[test]
    fn rejects_relative_and_windows_paths() {
        assert!(matches!(
            RemotePath::parse("relative/path"),
            Err(RemotePathError::NotAbsolute(_))
        ));
        assert!(matches!(
            RemotePath::parse("C:\\Users\\Antonio\\project"),
            Err(RemotePathError::NotAbsolute(_))
        ));
        assert!(matches!(
            RemotePath::parse(""),
            Err(RemotePathError::NotAbsolute(_))
        ));
    }

    #[test]
    fn rejects_unc_style_and_nul() {
        assert!(matches!(
            RemotePath::parse("//server/share"),
            Err(RemotePathError::DoubleSlash(_))
        ));
        assert!(matches!(
            RemotePath::parse("/tmp/a\0b"),
            Err(RemotePathError::NulByte)
        ));
    }
}
