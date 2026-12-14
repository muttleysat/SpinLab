#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if spinlab_lib::vst_probe_main() {
        return;
    }
    spinlab_lib::run()
}
