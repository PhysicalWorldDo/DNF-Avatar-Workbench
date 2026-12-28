// Use the same patched sources as the selected native dnflib distribution.
mod algorithm {
    include!(concat!(env!("OOZEXTRACT_SRC"), "/algorithm/mod.rs"));
}
mod decoder {
    include!(concat!(env!("OOZEXTRACT_SRC"), "/decoder/mod.rs"));
}
mod ooz {
    include!(concat!(env!("OOZEXTRACT_SRC"), "/ooz/mod.rs"));
}

pub use ooz::error::OozError;
pub use ooz::Extractor;
