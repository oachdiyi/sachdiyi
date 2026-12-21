use super::theme::Palette;
use std::ptr::null_mut;
use windows_sys::Win32::Foundation::{POINT, RECT};
use windows_sys::Win32::Graphics::Gdi::*;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

impl Rect {
    pub fn new(x: i32, y: i32, w: i32, h: i32) -> Self {
        Self {
            x,
            y,
            w: w.max(0),
            h: h.max(0),
        }
    }

    pub fn right(self) -> i32 {
        self.x + self.w
    }

    pub fn bottom(self) -> i32 {
        self.y + self.h
    }

    pub fn inset(self, amount: i32) -> Self {
        Self::new(
            self.x + amount,
            self.y + amount,
            self.w - amount * 2,
            self.h - amount * 2,
        )
    }

    pub fn contains(self, x: i32, y: i32) -> bool {
        x >= self.x && x < self.right() && y >= self.y && y < self.bottom()
    }

    fn raw(self) -> RECT {
        RECT {
            left: self.x,
            top: self.y,
            right: self.right(),
            bottom: self.bottom(),
        }
    }
}

pub struct Fonts {
    pub display: HFONT,
    pub headline: HFONT,
    pub title: HFONT,
    pub body: HFONT,
    pub label: HFONT,
    pub mono: HFONT,
}

impl Fonts {
    pub fn new(scale: f32) -> Self {
        Self {
            display: font(34.0, FW_BOLD, "Segoe UI Variable Display", scale),
            headline: font(25.0, FW_SEMIBOLD, "Segoe UI Variable Display", scale),
            title: font(17.0, FW_SEMIBOLD, "Segoe UI Variable", scale),
            body: font(13.0, FW_NORMAL, "Segoe UI Variable", scale),
            label: font(10.0, FW_SEMIBOLD, "Segoe UI Variable", scale),
            mono: font(13.0, FW_MEDIUM, "Cascadia Mono", scale),
        }
    }
}

impl Drop for Fonts {
    fn drop(&mut self) {
        unsafe {
            for font in [
                self.display,
                self.headline,
                self.title,
                self.body,
                self.label,
                self.mono,
            ] {
                if !font.is_null() {
                    DeleteObject(font as HGDIOBJ);
                }
            }
        }
    }
}

pub struct Painter<'a> {
    pub hdc: HDC,
    pub _fonts: &'a Fonts,
    pub palette: &'a Palette,
}

impl<'a> Painter<'a> {
    pub fn new(hdc: HDC, fonts: &'a Fonts, palette: &'a Palette) -> Self {
        unsafe {
            SetBkMode(hdc, TRANSPARENT as i32);
        }
        Self {
            hdc,
            _fonts: fonts,
            palette,
        }
    }

    pub fn fill(&self, rect: Rect, color: u32) {
        unsafe {
            let brush = CreateSolidBrush(color);
            let raw = rect.raw();
            FillRect(self.hdc, &raw, brush);
            DeleteObject(brush as HGDIOBJ);
        }
    }

    pub fn round_rect(
        &self,
        rect: Rect,
        radius: impl Into<f64>,
        color: u32,
        border: Option<(u32, i32)>,
    ) {
        let radius = radius.into().max(0.0).round() as i32;
        unsafe {
            let brush = CreateSolidBrush(color);
            let pen = match border {
                Some((border_color, width)) => CreatePen(PS_SOLID, width, border_color),
                None => CreatePen(PS_NULL, 1, 0),
            };
            let old_brush = SelectObject(self.hdc, brush as HGDIOBJ);
            let old_pen = SelectObject(self.hdc, pen as HGDIOBJ);
            RoundRect(
                self.hdc,
                rect.x,
                rect.y,
                rect.right(),
                rect.bottom(),
                radius * 2,
                radius * 2,
            );
            SelectObject(self.hdc, old_brush);
            SelectObject(self.hdc, old_pen);
            DeleteObject(brush as HGDIOBJ);
            DeleteObject(pen as HGDIOBJ);
        }
    }

    pub fn stroke_round_rect(&self, rect: Rect, radius: impl Into<f64>, color: u32, width: i32) {
        let radius = radius.into().max(0.0).round() as i32;
        unsafe {
            let brush = GetStockObject(NULL_BRUSH);
            let pen = CreatePen(PS_SOLID, width, color);
            let old_brush = SelectObject(self.hdc, brush);
            let old_pen = SelectObject(self.hdc, pen as HGDIOBJ);
            RoundRect(
                self.hdc,
                rect.x,
                rect.y,
                rect.right(),
                rect.bottom(),
                radius * 2,
                radius * 2,
            );
            SelectObject(self.hdc, old_brush);
            SelectObject(self.hdc, old_pen);
            DeleteObject(pen as HGDIOBJ);
        }
    }

    pub fn text(&self, rect: Rect, value: &str, font: HFONT, color: u32, alignment: u32) {
        let wide = wide(value);
        let mut raw = rect.raw();
        unsafe {
            let old_font = SelectObject(self.hdc, font as HGDIOBJ);
            SetTextColor(self.hdc, color);
            SetBkMode(self.hdc, TRANSPARENT as i32);
            DrawTextW(
                self.hdc,
                wide.as_ptr(),
                -1,
                &mut raw,
                DT_SINGLELINE | DT_VCENTER | DT_END_ELLIPSIS | DT_NOPREFIX | alignment,
            );
            SelectObject(self.hdc, old_font);
        }
    }

    pub fn multiline(&self, rect: Rect, value: &str, font: HFONT, color: u32) {
        let wide = wide(value);
        let mut raw = rect.raw();
        unsafe {
            let old_font = SelectObject(self.hdc, font as HGDIOBJ);
            SetTextColor(self.hdc, color);
            SetBkMode(self.hdc, TRANSPARENT as i32);
            DrawTextW(
                self.hdc,
                wide.as_ptr(),
                -1,
                &mut raw,
                DT_WORDBREAK | DT_TOP | DT_LEFT,
            );
            SelectObject(self.hdc, old_font);
        }
    }

    pub fn line(&self, x1: i32, y1: i32, x2: i32, y2: i32, color: u32, width: i32) {
        unsafe {
            let pen = CreatePen(PS_SOLID, width, color);
            let old_pen = SelectObject(self.hdc, pen as HGDIOBJ);
            MoveToEx(self.hdc, x1, y1, null_mut());
            LineTo(self.hdc, x2, y2);
            SelectObject(self.hdc, old_pen);
            DeleteObject(pen as HGDIOBJ);
        }
    }

    pub fn circle(&self, x: i32, y: i32, radius: i32, color: u32) {
        unsafe {
            let brush = CreateSolidBrush(color);
            let pen = CreatePen(PS_NULL, 1, 0);
            let old_brush = SelectObject(self.hdc, brush as HGDIOBJ);
            let old_pen = SelectObject(self.hdc, pen as HGDIOBJ);
            Ellipse(self.hdc, x - radius, y - radius, x + radius, y + radius);
            SelectObject(self.hdc, old_brush);
            SelectObject(self.hdc, old_pen);
            DeleteObject(brush as HGDIOBJ);
            DeleteObject(pen as HGDIOBJ);
        }
    }

    pub fn graph(&self, rect: Rect, values: &[f64], color: u32, area_color: u32) {
        for index in 0..=4 {
            let y = rect.y + rect.h * index / 4;
            self.line(rect.x, y, rect.right(), y, self.palette.grid, 1);
        }
        if values.is_empty() {
            return;
        }
        let maximum = values.iter().copied().fold(1.0_f64, f64::max).max(1.0);
        let denominator = values.len().saturating_sub(1).max(1) as i32;
        let points: Vec<POINT> = values
            .iter()
            .enumerate()
            .map(|(index, value)| POINT {
                x: rect.x + rect.w * index as i32 / denominator,
                y: rect.bottom() - (value.max(0.0) / maximum * rect.h as f64) as i32,
            })
            .collect();
        if points.len() > 1 {
            let mut area = Vec::with_capacity(points.len() + 2);
            area.push(POINT {
                x: points[0].x,
                y: rect.bottom(),
            });
            area.extend_from_slice(&points);
            area.push(POINT {
                x: points[points.len() - 1].x,
                y: rect.bottom(),
            });
            unsafe {
                let brush = CreateSolidBrush(area_color);
                let pen = CreatePen(PS_NULL, 1, 0);
                let old_brush = SelectObject(self.hdc, brush as HGDIOBJ);
                let old_pen = SelectObject(self.hdc, pen as HGDIOBJ);
                Polygon(self.hdc, area.as_ptr(), area.len() as i32);
                SelectObject(self.hdc, old_brush);
                SelectObject(self.hdc, old_pen);
                DeleteObject(brush as HGDIOBJ);
                DeleteObject(pen as HGDIOBJ);
                let pen = CreatePen(PS_SOLID, 2, color);
                let old_pen = SelectObject(self.hdc, pen as HGDIOBJ);
                Polyline(self.hdc, points.as_ptr(), points.len() as i32);
                SelectObject(self.hdc, old_pen);
                DeleteObject(pen as HGDIOBJ);
            }
        }
        if let Some(last) = points.last() {
            self.circle(last.x, last.y, 4, color);
        }
    }

    pub fn progress(&self, rect: Rect, fraction: f32, color: u32, track: u32) {
        let radius = rect.h / 2;
        self.round_rect(rect, radius, track, None);
        let fraction = fraction.clamp(0.0, 1.0);
        if fraction > 0.0 {
            let width = (rect.w as f32 * fraction).max(rect.h as f32) as i32;
            self.round_rect(
                Rect::new(rect.x, rect.y, width.min(rect.w), rect.h),
                radius,
                color,
                None,
            );
        }
    }
}

fn font(size: f32, weight: u32, face: &str, scale: f32) -> HFONT {
    let face = wide(face);
    unsafe {
        CreateFontW(
            -(size * scale).round() as i32,
            0,
            0,
            0,
            weight as i32,
            0,
            0,
            0,
            DEFAULT_CHARSET as u32,
            OUT_DEFAULT_PRECIS as u32,
            CLIP_DEFAULT_PRECIS as u32,
            CLEARTYPE_QUALITY as u32,
            (DEFAULT_PITCH | FF_DONTCARE) as u32,
            face.as_ptr(),
        )
    }
}

fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(std::iter::once(0)).collect()
}
