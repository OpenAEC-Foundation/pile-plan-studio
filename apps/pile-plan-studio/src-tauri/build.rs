mod openaec_bundle;

fn main() {
    openaec_bundle::module("..");
    tauri_build::build()
}
