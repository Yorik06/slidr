//! OS keychain storage for the GitHub token (macOS Keychain, Windows Credential Manager,
//! Linux Secret Service). The token is never written to disk by Slidr or logged.

use std::fmt;

const SERVICE: &str = "app.slidr.desktop";
const ACCOUNT: &str = "github-token";

/// A secret that cannot be accidentally printed.
#[derive(Clone)]
pub struct Token(String);

impl Token {
    pub fn new(s: String) -> Self {
        Token(s)
    }
    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for Token {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Token(***)")
    }
}

fn entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, ACCOUNT).map_err(|e| format!("Keychain unavailable: {e}"))
}

pub fn load() -> Result<Option<Token>, String> {
    match entry()?.get_password() {
        Ok(t) if !t.is_empty() => Ok(Some(Token(t))),
        Ok(_) | Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("Could not read the keychain: {e}")),
    }
}

pub fn store(token: &Token) -> Result<(), String> {
    entry()?.set_password(token.expose()).map_err(|e| format!("Could not save to the keychain: {e}"))
}

pub fn clear() -> Result<(), String> {
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Could not remove the keychain entry: {e}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_debug_is_redacted() {
        let t = Token::new("gho_secret".into());
        assert_eq!(format!("{t:?}"), "Token(***)");
        assert!(!format!("{t:?}").contains("secret"));
    }
}
