use std::ffi::c_void;
use std::mem::size_of;
use std::ptr::null_mut;
use windows_sys::Win32::Graphics::Dwm::DwmGetColorizationColor;
use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ThemeMode {
    System,
    Light,
    Dark,
}

impl ThemeMode {
    pub fn next(self) -> Self {
        match self {
            Self::System => Self::Light,
            Self::Light => Self::Dark,
            Self::Dark => Self::System,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::System => "System theme",
            Self::Light => "Light theme",
            Self::Dark => "Dark theme",
        }
    }

    pub fn is_light(self, system_light: bool) -> bool {
        match self {
            Self::System => system_light,
            Self::Light => true,
            Self::Dark => false,
        }
    }
}

#[derive(Clone, Debug)]
pub struct Palette {
    pub background: u32,
    pub surface: u32,
    pub surface_variant: u32,
    pub surface_container: u32,
    pub on_surface: u32,
    pub on_surface_variant: u32,
    pub primary: u32,
    pub on_primary: u32,
    pub primary_container: u32,
    pub on_primary_container: u32,
    pub secondary: u32,
    pub secondary_container: u32,
    pub tertiary: u32,
    pub tertiary_container: u32,
    pub outline: u32,
    pub grid: u32,
    pub success: u32,
    pub warning: u32,
    pub error: u32,
    pub shadow: u32,
}

impl Palette {
    pub fn new(accent: u32, mode: ThemeMode, system_light: bool) -> Self {
        let light = mode.is_light(system_light);
        let accent = if color_distance(accent, rgb(0, 0, 0)) < 24
            || color_distance(accent, rgb(255, 255, 255)) < 24
        {
            rgb(11, 87, 208)
        } else {
            accent
        };
        if light {
            Self {
                background: mix(rgb(255, 251, 255), accent, 0.025),
                surface: mix(rgb(255, 255, 255), accent, 0.035),
                surface_variant: mix(rgb(240, 244, 250), accent, 0.08),
                surface_container: mix(rgb(246, 248, 252), accent, 0.04),
                on_surface: mix(rgb(25, 28, 32), accent, 0.08),
                on_surface_variant: mix(rgb(83, 90, 99), accent, 0.12),
                primary: mix(accent, rgb(0, 0, 0), 0.18),
                on_primary: rgb(255, 255, 255),
                primary_container: mix(rgb(224, 235, 255), accent, 0.22),
                on_primary_container: mix(rgb(0, 25, 55), accent, 0.18),
                secondary: mix(rgb(116, 74, 128), accent, 0.18),
                secondary_container: mix(rgb(248, 228, 255), accent, 0.12),
                tertiary: mix(rgb(0, 105, 86), accent, 0.12),
                tertiary_container: mix(rgb(208, 245, 234), accent, 0.10),
                outline: mix(rgb(118, 124, 134), accent, 0.15),
                grid: mix(rgb(218, 222, 229), accent, 0.08),
                success: rgb(24, 128, 86),
                warning: rgb(173, 105, 0),
                error: rgb(179, 38, 30),
                shadow: mix(rgb(210, 214, 222), accent, 0.08),
            }
        } else {
            Self {
                background: mix(rgb(16, 19, 24), accent, 0.08),
                surface: mix(rgb(25, 29, 36), accent, 0.10),
                surface_variant: mix(rgb(38, 43, 52), accent, 0.13),
                surface_container: mix(rgb(31, 36, 44), accent, 0.10),
                on_surface: mix(rgb(231, 233, 238), accent, 0.06),
                on_surface_variant: mix(rgb(166, 173, 184), accent, 0.10),
                primary: mix(accent, rgb(255, 255, 255), 0.58),
                on_primary: mix(rgb(20, 25, 35), accent, 0.12),
                primary_container: mix(rgb(35, 55, 82), accent, 0.35),
                on_primary_container: mix(rgb(215, 232, 255), accent, 0.20),
                secondary: mix(rgb(239, 184, 255), accent, 0.20),
                secondary_container: mix(rgb(72, 45, 82), accent, 0.25),
                tertiary: mix(rgb(128, 213, 190), accent, 0.15),
                tertiary_container: mix(rgb(25, 70, 62), accent, 0.20),
                outline: mix(rgb(111, 119, 131), accent, 0.15),
                grid: mix(rgb(52, 59, 70), accent, 0.12),
                success: rgb(111, 207, 151),
                warning: rgb(255, 183, 77),
                error: rgb(255, 180, 171),
                shadow: mix(rgb(5, 8, 12), accent, 0.08),
            }
        }
    }
}

pub fn system_accent() -> u32 {
    let mut color = 0u32;
    let mut opaque = 0;
    let result = unsafe { DwmGetColorizationColor(&mut color, &mut opaque) };
    if result >= 0 {
        argb_to_colorref(color)
    } else {
        rgb(11, 87, 208)
    }
}

pub fn system_light() -> bool {
    let subkey = wide("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize");
    let value_name = wide("AppsUseLightTheme");
    let mut value = 1u32;
    let mut size = size_of::<u32>() as u32;
    let result = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            subkey.as_ptr(),
            value_name.as_ptr(),
            RRF_RT_REG_DWORD,
            null_mut(),
            &mut value as *mut u32 as *mut c_void,
            &mut size,
        )
    };
    if result == 0 {
        value != 0
    } else {
        true
    }
}

pub fn rgb(red: u8, green: u8, blue: u8) -> u32 {
    red as u32 | (green as u32) << 8 | (blue as u32) << 16
}

pub fn mix(first: u32, second: u32, amount: f32) -> u32 {
    let amount = amount.clamp(0.0, 1.0);
    let r = (channel(first, 0) as f32 * (1.0 - amount) + channel(second, 0) as f32 * amount).round()
        as u8;
    let g = (channel(first, 1) as f32 * (1.0 - amount) + channel(second, 1) as f32 * amount).round()
        as u8;
    let b = (channel(first, 2) as f32 * (1.0 - amount) + channel(second, 2) as f32 * amount).round()
        as u8;
    rgb(r, g, b)
}

fn channel(color: u32, index: u8) -> u8 {
    (color >> (index * 8)) as u8
}

fn color_distance(first: u32, second: u32) -> u32 {
    (0..3)
        .map(|index| {
            let difference = channel(first, index) as i32 - channel(second, index) as i32;
            (difference * difference) as u32
        })
        .sum()
}

fn argb_to_colorref(color: u32) -> u32 {
    rgb(
        ((color >> 16) & 0xff) as u8,
        ((color >> 8) & 0xff) as u8,
        (color & 0xff) as u8,
    )
}

fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(std::iter::once(0)).collect()
}
