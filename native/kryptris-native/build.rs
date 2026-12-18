fn main() {
    napi_build::setup();

    // VERSIONINFO with the product name and version of Kryptris, as on Kryptris.exe (SignPath
    // requires both on every signed file). tests/unit/native-workspace.test.ts keeps these values
    // in step with package.json. Only a Windows host has the MSVC resource compiler; cargo check
    // or clippy for a Windows target on another host skips the resource.
    if cfg!(windows) && std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut resource = winresource::WindowsResource::new();
        resource
            .set_language(0x0409)
            // VFT_DLL
            .set_version_info(winresource::VersionInfo::FILETYPE, 2)
            .set("ProductName", "Kryptris")
            .set("CompanyName", "Kryptris")
            .set("FileDescription", "Kryptris (natives Modul)")
            .set("LegalCopyright", "Copyright © 2026 Kryptris contributors")
            .set("InternalName", "kryptris_native")
            .set("OriginalFilename", "kryptris_native.node");
        resource
            .compile()
            .expect("VERSIONINFO von kryptris-native ließ sich nicht übersetzen");
    }
}
