/// The pipe prefix of the release variant (scripts/write-features.mjs, PIPE_PREFIX).
const RELEASE_PIPE_PREFIX: &str = "kryptris-browser-";

fn main() {
    // The relay finds the pipe of its own build variant only (ADR 0012): scripts/build-native.mjs
    // passes PIPE_PREFIX of KRYPTRIS_BUILD_VARIANT. Without it (cargo check, clippy, tests) the
    // relay gets the release prefix. tests/unit/native-workspace.test.ts keeps both in step.
    println!("cargo:rerun-if-env-changed=KRYPTRIS_PIPE_PREFIX");
    let prefix =
        std::env::var("KRYPTRIS_PIPE_PREFIX").unwrap_or_else(|_| RELEASE_PIPE_PREFIX.into());
    let valid = (1..=40).contains(&prefix.len())
        && prefix.ends_with('-')
        && prefix
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-');
    if !valid {
        panic!("KRYPTRIS_PIPE_PREFIX ist kein gültiges Pipe-Präfix: {prefix:?}");
    }
    println!("cargo:rustc-env=KRYPTRIS_RELAY_PIPE_PREFIX={prefix}");

    // VERSIONINFO with the product name and version of Kryptris, as on Kryptris.exe (SignPath
    // requires both on every signed file). tests/unit/native-workspace.test.ts keeps these values
    // in step with package.json. Only a Windows host has the MSVC resource compiler; cargo check
    // or clippy for a Windows target on another host skips the resource.
    if cfg!(windows) && std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut resource = winresource::WindowsResource::new();
        resource
            .set_language(0x0409)
            // VFT_APP
            .set_version_info(winresource::VersionInfo::FILETYPE, 1)
            .set("ProductName", "Kryptris")
            .set("CompanyName", "Kryptris")
            .set("FileDescription", "Kryptris (Browser-Relay)")
            .set("LegalCopyright", "Copyright © 2026 Kryptris contributors")
            .set("InternalName", "kryptris-browser-host")
            .set("OriginalFilename", "kryptris-browser-host.exe");
        resource
            .compile()
            .expect("VERSIONINFO von kryptris-browser-host ließ sich nicht übersetzen");
    }
}
