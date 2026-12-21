use super::draw::{Fonts, Painter, Rect};
use super::theme::{system_accent, system_light, Palette, ThemeMode};
use crate::model::{
    AppEvent, DiagnosticSample, DiagnosticSummary, LatencyStats, NetworkInfo, SpeedPhase,
    SpeedSample, SpeedSummary, TestConfig,
};
use crate::service::Service;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender};
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::{Duration, Instant};
use windows_sys::Win32::Foundation::HWND;
use windows_sys::Win32::Graphics::Gdi::{DT_CENTER, DT_LEFT, DT_RIGHT};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    VK_1, VK_2, VK_3, VK_ESCAPE, VK_F5, VK_RETURN,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Page {
    Overview,
    Diagnostics,
    Speed,
}

struct MetricContent {
    label: &'static str,
    value: String,
    unit: &'static str,
    subtitle: &'static str,
    accent: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    Tab(Page),
    StartDiagnostics,
    CancelDiagnostics,
    StartSpeed,
    CancelSpeed,
    DiagnosticDurationDown,
    DiagnosticDurationUp,
    SpeedDurationDown,
    SpeedDurationUp,
    CycleTheme,
    RefreshNetwork,
}

pub struct App {
    pub hwnd: HWND,
    pub width: i32,
    pub height: i32,
    pub scale: f32,
    pub page: Page,
    pub theme_mode: ThemeMode,
    pub palette: Palette,
    pub fonts: Fonts,
    pub hover: Option<Action>,
    pub pressed: Option<Action>,
    service: Service,
    events_tx: Sender<AppEvent>,
    events_rx: Receiver<AppEvent>,
    test_cancel: Arc<AtomicBool>,
    discovery_cancel: Arc<AtomicBool>,
    worker: Option<JoinHandle<()>>,
    discovery_worker: Option<JoinHandle<()>>,
    pub network: NetworkInfo,
    pub config: TestConfig,
    pub diagnostic_active: bool,
    pub speed_active: bool,
    pub diagnostic_samples: Vec<DiagnosticSample>,
    pub diagnostic_summary: Option<DiagnosticSummary>,
    pub speed_phase: SpeedPhase,
    pub speed_samples: Vec<SpeedSample>,
    pub speed_summary: Option<SpeedSummary>,
    pub live_download: f64,
    pub live_upload: f64,
    pub live_latency: LatencyStats,
    pub status: String,
    pub status_error: bool,
    animation_started: Instant,
    hover_started: Instant,
}

impl App {
    pub fn new(
        service: Service,
        events_tx: Sender<AppEvent>,
        events_rx: Receiver<AppEvent>,
    ) -> Self {
        let theme_mode = ThemeMode::System;
        let palette = Palette::new(system_accent(), theme_mode, system_light());
        Self {
            hwnd: std::ptr::null_mut(),
            width: 1180,
            height: 820,
            scale: 1.0,
            page: Page::Overview,
            theme_mode,
            palette,
            fonts: Fonts::new(1.0),
            hover: None,
            pressed: None,
            service,
            events_tx,
            events_rx,
            test_cancel: Arc::new(AtomicBool::new(false)),
            discovery_cancel: Arc::new(AtomicBool::new(false)),
            worker: None,
            discovery_worker: None,
            network: NetworkInfo::default(),
            config: TestConfig::default(),
            diagnostic_active: false,
            speed_active: false,
            diagnostic_samples: Vec::new(),
            diagnostic_summary: None,
            speed_phase: SpeedPhase::Preparing,
            speed_samples: Vec::new(),
            speed_summary: None,
            live_download: 0.0,
            live_upload: 0.0,
            live_latency: LatencyStats::default(),
            status: "Discovering your connection…".into(),
            status_error: false,
            animation_started: Instant::now(),
            hover_started: Instant::now(),
        }
    }

    pub fn start_discovery(&mut self) {
        if self
            .discovery_worker
            .as_ref()
            .is_some_and(|worker| !worker.is_finished())
        {
            return;
        }
        self.discovery_worker.take();
        self.discovery_cancel.store(true, Ordering::Relaxed);
        self.discovery_cancel = Arc::new(AtomicBool::new(false));
        self.status = "Discovering your connection…".into();
        self.status_error = false;
        self.discovery_worker = Some(
            self.service
                .spawn_discovery(self.events_tx.clone(), self.discovery_cancel.clone()),
        );
    }

    pub fn cancel_all(&mut self) {
        self.test_cancel.store(true, Ordering::Relaxed);
        self.discovery_cancel.store(true, Ordering::Relaxed);
    }

    pub fn poll_events(&mut self) {
        let mut changed = false;
        while let Ok(event) = self.events_rx.try_recv() {
            changed = true;
            match event {
                AppEvent::NetworkInfo(Ok(info)) => {
                    self.network = info;
                    self.status = "Connection details updated".into();
                    self.status_error = false;
                }
                AppEvent::NetworkInfo(Err(error)) => {
                    self.status = error;
                    self.status_error = true;
                }
                AppEvent::DiagnosticSample(sample) => {
                    push_bounded(&mut self.diagnostic_samples, sample, 600);
                }
                AppEvent::DiagnosticFinished(Ok(summary)) => {
                    self.diagnostic_active = false;
                    self.diagnostic_summary = Some(summary);
                    self.worker.take();
                    self.status = "Latency diagnostic complete".into();
                    self.status_error = false;
                }
                AppEvent::DiagnosticFinished(Err(error)) => {
                    self.diagnostic_active = false;
                    self.worker.take();
                    let cancelled = error == "Test cancelled";
                    self.status = if cancelled {
                        "Latency diagnostic cancelled".into()
                    } else {
                        error
                    };
                    self.status_error = !cancelled;
                }
                AppEvent::SpeedPhase(phase) => {
                    self.speed_phase = phase;
                }
                AppEvent::SpeedSample(sample) => {
                    match sample.phase {
                        SpeedPhase::Download => self.live_download = sample.mbps,
                        SpeedPhase::Upload => self.live_upload = sample.mbps,
                        _ => {}
                    }
                    if sample.latency.sent > 0 {
                        self.live_latency = sample.latency;
                    }
                    push_bounded(&mut self.speed_samples, sample, 600);
                }
                AppEvent::SpeedFinished(Ok(summary)) => {
                    self.speed_active = false;
                    self.speed_phase = SpeedPhase::Complete;
                    self.live_download = summary.download_mbps.unwrap_or(0.0);
                    self.live_upload = summary.upload_mbps.unwrap_or(0.0);
                    self.speed_summary = Some(summary);
                    self.worker.take();
                    self.status = "Speed test complete".into();
                    self.status_error = false;
                }
                AppEvent::SpeedFinished(Err(error)) => {
                    self.speed_active = false;
                    self.worker.take();
                    let cancelled = error == "Test cancelled";
                    self.status = if cancelled {
                        "Speed test cancelled".into()
                    } else {
                        error
                    };
                    self.status_error = !cancelled;
                }
                AppEvent::Status(status) => {
                    self.status = status;
                    self.status_error = false;
                }
            }
        }
        if changed {
            self.update_timer();
        }
    }

    pub fn update_timer(&self) {
        if !self.hwnd.is_null() {
            let active = self.diagnostic_active || self.speed_active;
            let interval = if active { 33 } else { 180 };
            unsafe {
                windows_sys::Win32::UI::WindowsAndMessaging::SetTimer(self.hwnd, 1, interval, None);
            }
        }
    }

    pub fn resize(&mut self, width: i32, height: i32, dpi: u32) {
        self.width = width.max(1);
        self.height = height.max(1);
        let scale = (dpi.max(96) as f32 / 96.0).max(0.75);
        if (scale - self.scale).abs() > 0.01 {
            self.scale = scale;
            self.fonts = Fonts::new(scale);
        }
    }

    pub fn refresh_theme(&mut self) {
        self.palette = Palette::new(system_accent(), self.theme_mode, system_light());
    }

    pub fn mouse_move(&mut self, x: i32, y: i32) -> bool {
        let hover = self.hit_test(x, y);
        if hover != self.hover {
            self.hover = hover;
            self.hover_started = Instant::now();
            true
        } else {
            false
        }
    }

    pub fn mouse_down(&mut self, x: i32, y: i32) -> Option<Action> {
        let action = self.hit_test(x, y);
        self.pressed = action;
        action
    }

    pub fn mouse_up(&mut self, x: i32, y: i32) -> Option<Action> {
        let action = self.hit_test(x, y);
        let pressed = self.pressed.take();
        if action.is_some() && action == pressed {
            action
        } else {
            None
        }
    }

    pub fn mouse_leave(&mut self) {
        self.hover = None;
        self.pressed = None;
    }

    pub fn activate(&mut self, action: Action) {
        match action {
            Action::Tab(page) => self.page = page,
            Action::StartDiagnostics => self.start_diagnostics(),
            Action::CancelDiagnostics | Action::CancelSpeed => self.cancel_test(),
            Action::StartSpeed => self.start_speed(),
            Action::DiagnosticDurationDown => self.adjust_diagnostic_duration(-5),
            Action::DiagnosticDurationUp => self.adjust_diagnostic_duration(5),
            Action::SpeedDurationDown => self.adjust_speed_duration(-2),
            Action::SpeedDurationUp => self.adjust_speed_duration(2),
            Action::CycleTheme => {
                self.theme_mode = self.theme_mode.next();
                self.refresh_theme();
            }
            Action::RefreshNetwork => self.start_discovery(),
        }
        self.update_timer();
    }

    pub fn key_down(&mut self, key: u16) {
        match key {
            VK_1 => self.activate(Action::Tab(Page::Overview)),
            VK_2 => self.activate(Action::Tab(Page::Diagnostics)),
            VK_3 => self.activate(Action::Tab(Page::Speed)),
            VK_F5 => self.activate(Action::StartSpeed),
            VK_RETURN => match self.page {
                Page::Overview | Page::Speed => self.activate(Action::StartSpeed),
                Page::Diagnostics => self.activate(Action::StartDiagnostics),
            },
            VK_ESCAPE => self.cancel_test(),
            _ => {}
        }
    }

    pub fn hit_test(&self, x: i32, y: i32) -> Option<Action> {
        self.action_rects()
            .into_iter()
            .rev()
            .find_map(|(action, rect)| rect.contains(x, y).then_some(action))
    }

    pub fn paint(&self, hdc: windows_sys::Win32::Graphics::Gdi::HDC) {
        let painter = Painter::new(hdc, &self.fonts, &self.palette);
        painter.fill(
            Rect::new(0, 0, self.width, self.height),
            self.palette.background,
        );
        self.draw_header(&painter);
        match self.page {
            Page::Overview => self.draw_overview(&painter),
            Page::Diagnostics => self.draw_diagnostics(&painter),
            Page::Speed => self.draw_speed(&painter),
        }
        self.draw_footer(&painter);
    }

    fn start_diagnostics(&mut self) {
        if self.diagnostic_active || self.speed_active {
            return;
        }
        self.worker.take();
        self.test_cancel = Arc::new(AtomicBool::new(false));
        self.diagnostic_samples.clear();
        self.diagnostic_summary = None;
        self.diagnostic_active = true;
        self.page = Page::Diagnostics;
        self.status = "Selecting the lowest-latency target…".into();
        self.status_error = false;
        self.worker = Some(self.service.spawn_diagnostics(
            self.config.clone(),
            self.events_tx.clone(),
            self.test_cancel.clone(),
        ));
    }

    fn start_speed(&mut self) {
        if self.diagnostic_active || self.speed_active {
            return;
        }
        self.worker.take();
        self.test_cancel = Arc::new(AtomicBool::new(false));
        self.speed_samples.clear();
        self.speed_summary = None;
        self.live_download = 0.0;
        self.live_upload = 0.0;
        self.live_latency = LatencyStats::default();
        self.speed_phase = SpeedPhase::Preparing;
        self.speed_active = true;
        self.page = Page::Speed;
        self.status = "Preparing an adaptive speed test…".into();
        self.status_error = false;
        self.worker = Some(self.service.spawn_speed_test(
            self.config.clone(),
            self.events_tx.clone(),
            self.test_cancel.clone(),
        ));
    }

    fn cancel_test(&mut self) {
        if self.diagnostic_active || self.speed_active {
            self.test_cancel.store(true, Ordering::Relaxed);
            self.status = "Cancelling safely…".into();
        }
    }

    fn adjust_diagnostic_duration(&mut self, seconds: i64) {
        if self.diagnostic_active {
            return;
        }
        let current = self.config.diagnostic_duration.as_secs() as i64;
        self.config.diagnostic_duration =
            Duration::from_secs((current + seconds).clamp(5, 60) as u64);
    }

    fn adjust_speed_duration(&mut self, seconds: i64) {
        if self.speed_active {
            return;
        }
        let current = self.config.speed_duration.as_secs() as i64;
        self.config.speed_duration = Duration::from_secs((current + seconds).clamp(4, 30) as u64);
    }

    fn action_rects(&self) -> Vec<(Action, Rect)> {
        let w = self.logical_width();
        let mut actions = vec![
            (
                Action::Tab(Page::Overview),
                self.r(28.0, 104.0, 142.0, 44.0),
            ),
            (
                Action::Tab(Page::Diagnostics),
                self.r(178.0, 104.0, 142.0, 44.0),
            ),
            (Action::Tab(Page::Speed), self.r(328.0, 104.0, 142.0, 44.0)),
            (Action::CycleTheme, self.r(w - 174.0, 28.0, 146.0, 38.0)),
        ];
        match self.page {
            Page::Overview => {
                actions.push((Action::StartSpeed, self.r(56.0, 312.0, 202.0, 38.0)));
                actions.push((
                    Action::RefreshNetwork,
                    self.r(w - 184.0, 548.0, 136.0, 34.0),
                ));
            }
            Page::Diagnostics => {
                actions.push((
                    Action::DiagnosticDurationDown,
                    self.r(w - 492.0, 184.0, 38.0, 38.0),
                ));
                actions.push((
                    Action::DiagnosticDurationUp,
                    self.r(w - 348.0, 184.0, 38.0, 38.0),
                ));
                actions.push((
                    if self.diagnostic_active {
                        Action::CancelDiagnostics
                    } else {
                        Action::StartDiagnostics
                    },
                    self.r(w - 292.0, 180.0, 244.0, 46.0),
                ));
            }
            Page::Speed => {
                actions.push((
                    Action::SpeedDurationDown,
                    self.r(w - 492.0, 184.0, 38.0, 38.0),
                ));
                actions.push((
                    Action::SpeedDurationUp,
                    self.r(w - 348.0, 184.0, 38.0, 38.0),
                ));
                actions.push((
                    if self.speed_active {
                        Action::CancelSpeed
                    } else {
                        Action::StartSpeed
                    },
                    self.r(w - 292.0, 180.0, 244.0, 46.0),
                ));
            }
        }
        actions
    }

    fn draw_header(&self, painter: &Painter) {
        let w = self.logical_width();
        painter.round_rect(
            self.r(28.0, 24.0, 46.0, 46.0),
            15.0,
            self.palette.primary,
            None,
        );
        painter.text(
            self.r(28.0, 24.0, 46.0, 46.0),
            "N",
            self.fonts.headline,
            self.palette.on_primary,
            DT_CENTER,
        );
        painter.text(
            self.r(88.0, 22.0, 260.0, 34.0),
            "netpulse",
            self.fonts.headline,
            self.palette.on_surface,
            DT_LEFT,
        );
        painter.text(
            self.r(90.0, 55.0, 300.0, 18.0),
            "NETWORK INTELLIGENCE",
            self.fonts.label,
            self.palette.primary,
            DT_LEFT,
        );

        let status_rect = self.r(w - 526.0, 28.0, 330.0, 38.0);
        painter.round_rect(status_rect, 19.0, self.palette.surface_variant, None);
        let pulse = if self.diagnostic_active || self.speed_active {
            (self.animation_started.elapsed().as_secs_f32() * 4.0)
                .sin()
                .abs()
                * 1.5
        } else {
            0.0
        };
        painter.circle(
            status_rect.x + self.s(18.0),
            status_rect.y + status_rect.h / 2,
            self.s(4.0 + pulse),
            self.palette.success,
        );
        let status = format!(
            "{}  ·  {}",
            self.network.connection.label(),
            self.network.local_ip
        );
        painter.text(
            Rect::new(
                status_rect.x + self.s(30.0),
                status_rect.y,
                status_rect.w - self.s(60.0),
                status_rect.h,
            ),
            &status,
            self.fonts.body,
            self.palette.on_surface_variant,
            DT_LEFT,
        );
        self.draw_button(
            painter,
            Action::CycleTheme,
            &format!("◐  {}", self.theme_mode.label()),
            false,
        );

        painter.round_rect(
            self.r(28.0, 104.0, 442.0, 44.0),
            22.0,
            self.palette.surface_container,
            None,
        );
        for (page, label) in [
            (Page::Overview, "Overview"),
            (Page::Diagnostics, "Latency lab"),
            (Page::Speed, "Speed test"),
        ] {
            let action = Action::Tab(page);
            let rect = self.rect_for(action).unwrap();
            let selected = self.page == page;
            let color = if selected {
                self.palette.primary_container
            } else if self.hover == Some(action) {
                self.palette.surface_variant
            } else {
                self.palette.surface_container
            };
            painter.round_rect(rect, 18.0, color, None);
            if selected {
                painter.stroke_round_rect(rect, 18.0, self.palette.primary, 1);
            }
            painter.text(
                rect,
                label,
                self.fonts.body,
                if selected {
                    self.palette.on_primary_container
                } else {
                    self.palette.on_surface_variant
                },
                DT_CENTER,
            );
        }
        painter.text(
            self.r(w - 330.0, 112.0, 300.0, 26.0),
            "LIVE  /  REAL NETWORK DATA",
            self.fonts.label,
            self.palette.on_surface_variant,
            DT_RIGHT,
        );
    }

    fn draw_overview(&self, painter: &Painter) {
        let w = self.logical_width();
        let h = self.logical_height();
        let hero = self.r(28.0, 174.0, w - 56.0, 184.0);
        painter.round_rect(
            self.r(28.0, 180.0, w - 56.0, 184.0),
            28.0,
            self.palette.shadow,
            None,
        );
        painter.round_rect(
            hero,
            28.0,
            self.palette.surface,
            Some((self.palette.outline, 1)),
        );
        painter.text(
            self.r(54.0, 196.0, 420.0, 20.0),
            "CONNECTION OVERVIEW",
            self.fonts.label,
            self.palette.primary,
            DT_LEFT,
        );
        painter.text(
            self.r(54.0, 224.0, 560.0, 44.0),
            "Your network, in focus.",
            self.fonts.display,
            self.palette.on_surface,
            DT_LEFT,
        );
        painter.multiline(
            self.r(56.0, 274.0, 480.0, 34.0),
            "Real-time diagnostics, adaptive HTTPS transfers, and loaded latency — without a browser or external runtime.",
            self.fonts.body,
            self.palette.on_surface_variant,
        );
        self.draw_button(painter, Action::StartSpeed, "Run speed test  →", true);

        let latency = self.current_latency();
        painter.text(
            self.r(w - 356.0, 194.0, 280.0, 20.0),
            "IDLE LATENCY",
            self.fonts.label,
            self.palette.on_surface_variant,
            DT_RIGHT,
        );
        painter.text(
            self.r(w - 356.0, 216.0, 280.0, 58.0),
            &format!("{} ms", optional_number(latency.avg_ms, 0)),
            self.fonts.display,
            self.palette.primary,
            DT_RIGHT,
        );
        let values = self.diagnostic_values();
        if values.is_empty() {
            painter.text(
                self.r(w - 356.0, 292.0, 280.0, 36.0),
                "Run a diagnostic for a live trace",
                self.fonts.body,
                self.palette.on_surface_variant,
                DT_RIGHT,
            );
        } else {
            painter.graph(
                self.r(w - 356.0, 282.0, 280.0, 54.0),
                &values,
                self.palette.primary,
                self.palette.primary_container,
            );
        }

        let gap = 16.0;
        let card_w = (w - 56.0 - gap * 2.0) / 3.0;
        let y = 378.0;
        let download = self
            .speed_summary
            .as_ref()
            .and_then(|summary| summary.download_mbps)
            .unwrap_or(self.live_download);
        let upload = self
            .speed_summary
            .as_ref()
            .and_then(|summary| summary.upload_mbps)
            .unwrap_or(self.live_upload);
        let loss = self.current_latency().loss_percent;
        self.metric_card(
            painter,
            self.r(28.0, y, card_w, 132.0),
            MetricContent {
                label: "DOWNLOAD",
                value: number_or_dash(download, 1),
                unit: "Mbps",
                subtitle: "Adaptive HTTPS",
                accent: self.palette.primary,
            },
        );
        self.metric_card(
            painter,
            self.r(28.0 + card_w + gap, y, card_w, 132.0),
            MetricContent {
                label: "UPLOAD",
                value: number_or_dash(upload, 1),
                unit: "Mbps",
                subtitle: "Chunked POST",
                accent: self.palette.secondary,
            },
        );
        self.metric_card(
            painter,
            self.r(28.0 + (card_w + gap) * 2.0, y, card_w, 132.0),
            MetricContent {
                label: "PACKET LOSS",
                value: format!("{loss:.1}"),
                unit: "%",
                subtitle: "Latest latency series",
                accent: self.palette.tertiary,
            },
        );

        let network_y = 530.0;
        let network_h = (h - network_y - 58.0).max(112.0);
        let card = self.r(28.0, network_y, w - 56.0, network_h);
        painter.round_rect(card, 24.0, self.palette.surface_container, None);
        painter.text(
            self.r(52.0, network_y + 18.0, 360.0, 26.0),
            "Connection details",
            self.fonts.title,
            self.palette.on_surface,
            DT_LEFT,
        );
        self.draw_button(painter, Action::RefreshNetwork, "Refresh  ↻", false);
        let column_w = (w - 104.0) / 4.0;
        let details_y = network_y + 58.0;
        for (index, (label, value)) in [
            ("LOCAL IP", self.network.local_ip.clone()),
            (
                "PUBLIC IP",
                self.network
                    .public_ip
                    .clone()
                    .unwrap_or_else(|| "Unavailable".into()),
            ),
            ("ACTIVE INTERFACE", self.network.interface_name.clone()),
            ("CONNECTION", self.network.connection.label().into()),
        ]
        .iter()
        .enumerate()
        {
            let x = 52.0 + column_w * index as f32;
            painter.text(
                self.r(x, details_y, column_w - 14.0, 18.0),
                label,
                self.fonts.label,
                self.palette.on_surface_variant,
                DT_LEFT,
            );
            painter.text(
                self.r(x, details_y + 23.0, column_w - 14.0, 30.0),
                value,
                self.fonts.mono,
                self.palette.on_surface,
                DT_LEFT,
            );
        }
        if let Some(speed) = self.network.link_speed_mbps {
            painter.text(
                self.r(52.0, network_y + network_h - 28.0, 400.0, 18.0),
                &format!("Link speed  ·  {speed} Mbps"),
                self.fonts.label,
                self.palette.on_surface_variant,
                DT_LEFT,
            );
        }
    }

    fn draw_diagnostics(&self, painter: &Painter) {
        let w = self.logical_width();
        painter.text(
            self.r(28.0, 174.0, (w - 560.0).max(280.0), 38.0),
            "Latency lab",
            self.fonts.headline,
            self.palette.on_surface,
            DT_LEFT,
        );
        painter.text(
            self.r(30.0, 214.0, (w - 560.0).max(320.0), 22.0),
            "ICMP echo with HTTPS fallback · min, max, average, jitter and loss",
            self.fonts.body,
            self.palette.on_surface_variant,
            DT_LEFT,
        );
        self.draw_duration_controls(painter, true);

        let card = self.r(28.0, 248.0, w - 56.0, 270.0);
        painter.round_rect(
            card,
            26.0,
            self.palette.surface,
            Some((self.palette.outline, 1)),
        );
        let stats = self.current_latency();
        painter.text(
            self.r(54.0, 268.0, 260.0, 18.0),
            "CURRENT ROUND TRIP",
            self.fonts.label,
            self.palette.on_surface_variant,
            DT_LEFT,
        );
        painter.text(
            self.r(52.0, 290.0, 300.0, 62.0),
            &format!(
                "{} ms",
                optional_number(
                    self.diagnostic_samples
                        .last()
                        .and_then(|sample| sample.rtt_ms)
                        .or(stats.avg_ms),
                    1
                )
            ),
            self.fonts.display,
            self.palette.primary,
            DT_LEFT,
        );
        let stat_x = w - 480.0;
        for (index, (label, value)) in [
            ("MIN", optional_number(stats.min_ms, 1)),
            ("AVG", optional_number(stats.avg_ms, 1)),
            ("MAX", optional_number(stats.max_ms, 1)),
        ]
        .iter()
        .enumerate()
        {
            let x = stat_x + index as f32 * 142.0;
            painter.text(
                self.r(x, 272.0, 124.0, 18.0),
                label,
                self.fonts.label,
                self.palette.on_surface_variant,
                DT_CENTER,
            );
            painter.text(
                self.r(x, 298.0, 124.0, 38.0),
                &format!("{value} ms"),
                self.fonts.title,
                self.palette.on_surface,
                DT_CENTER,
            );
        }
        let values = self.diagnostic_values();
        let graph_rect = self.r(54.0, 366.0, w - 108.0, 126.0);
        if values.is_empty() {
            painter.text(
                graph_rect,
                "Start a diagnostic to see a live latency trace",
                self.fonts.body,
                self.palette.on_surface_variant,
                DT_CENTER,
            );
        } else {
            painter.graph(
                graph_rect,
                &values,
                self.palette.primary,
                self.palette.primary_container,
            );
        }

        let y = 538.0;
        let gap = 12.0;
        let card_w = (w - 56.0 - gap * 3.0) / 4.0;
        let summary = self.diagnostic_summary.as_ref();
        let method = summary
            .map(|summary| summary.method.label())
            .unwrap_or("Auto select");
        let target = summary
            .map(|summary| summary.target.as_str())
            .unwrap_or("Lowest latency target");
        self.small_stat(
            painter,
            self.r(28.0, y, card_w, 112.0),
            "JITTER",
            &format!("{} ms", optional_number(stats.jitter_ms, 1)),
            self.palette.secondary,
        );
        self.small_stat(
            painter,
            self.r(28.0 + (card_w + gap), y, card_w, 112.0),
            "PACKET LOSS",
            &format!("{:.1} %", stats.loss_percent),
            self.palette.tertiary,
        );
        self.small_stat(
            painter,
            self.r(28.0 + (card_w + gap) * 2.0, y, card_w, 112.0),
            "PROBES",
            &format!("{} / {}", stats.received, stats.sent),
            self.palette.primary,
        );
        let method_card = self.r(28.0 + (card_w + gap) * 3.0, y, card_w, 112.0);
        painter.round_rect(method_card, 20.0, self.palette.surface_container, None);
        painter.text(
            self.raw_rect(
                method_card.x + self.s(16.0),
                method_card.y + self.s(14.0),
                method_card.w - self.s(32.0),
                18.0,
            ),
            "METHOD",
            self.fonts.label,
            self.palette.on_surface_variant,
            DT_LEFT,
        );
        painter.text(
            self.raw_rect(
                method_card.x + self.s(16.0),
                method_card.y + self.s(38.0),
                method_card.w - self.s(32.0),
                26.0,
            ),
            method,
            self.fonts.body,
            self.palette.on_surface,
            DT_LEFT,
        );
        painter.text(
            self.raw_rect(
                method_card.x + self.s(16.0),
                method_card.y + self.s(70.0),
                method_card.w - self.s(32.0),
                24.0,
            ),
            target,
            self.fonts.label,
            self.palette.primary,
            DT_LEFT,
        );
    }

    fn draw_speed(&self, painter: &Painter) {
        let w = self.logical_width();
        let h = self.logical_height();
        painter.text(
            self.r(28.0, 174.0, (w - 560.0).max(280.0), 38.0),
            "Speed test",
            self.fonts.headline,
            self.palette.on_surface,
            DT_LEFT,
        );
        painter.text(
            self.r(30.0, 214.0, (w - 560.0).max(320.0), 22.0),
            "Pilot-calibrated concurrency · idle, download and upload latency",
            self.fonts.body,
            self.palette.on_surface_variant,
            DT_LEFT,
        );
        self.draw_duration_controls(painter, false);

        let hero = self.r(28.0, 248.0, w - 56.0, 174.0);
        painter.round_rect(hero, 28.0, self.palette.primary_container, None);
        painter.round_rect(
            self.r(52.0, 266.0, 164.0, 30.0),
            15.0,
            self.palette.surface,
            None,
        );
        painter.text(
            self.r(52.0, 266.0, 164.0, 30.0),
            self.speed_phase.label(),
            self.fonts.label,
            self.palette.primary,
            DT_CENTER,
        );
        let half = (w - 104.0) / 2.0;
        painter.text(
            self.r(54.0, 308.0, half - 20.0, 18.0),
            "DOWNLOAD",
            self.fonts.label,
            self.palette.on_primary_container,
            DT_LEFT,
        );
        painter.text(
            self.r(52.0, 330.0, half - 20.0, 58.0),
            &format!("{} Mbps", number_or_dash(self.live_download, 1)),
            self.fonts.display,
            self.palette.on_primary_container,
            DT_LEFT,
        );
        painter.text(
            self.r(54.0 + half, 308.0, half - 20.0, 18.0),
            "UPLOAD",
            self.fonts.label,
            self.palette.on_primary_container,
            DT_LEFT,
        );
        painter.text(
            self.r(52.0 + half, 330.0, half - 20.0, 58.0),
            &format!("{} Mbps", number_or_dash(self.live_upload, 1)),
            self.fonts.display,
            self.palette.on_primary_container,
            DT_LEFT,
        );
        painter.progress(
            self.r(54.0, 392.0, w - 108.0, 8.0),
            self.speed_progress(),
            self.palette.primary,
            self.palette.surface_variant,
        );

        let graph_card = self.r(28.0, 440.0, w - 56.0, 148.0);
        painter.round_rect(
            graph_card,
            22.0,
            self.palette.surface,
            Some((self.palette.outline, 1)),
        );
        if let Some(summary) = self.speed_summary.as_ref() {
            painter.text(
                self.r(52.0, 454.0, w - 104.0, 20.0),
                &format!(
                    "RESULT SUMMARY  ·  {}  ·  {:.1} s",
                    summary.server,
                    summary.duration.as_secs_f64()
                ),
                self.fonts.label,
                self.palette.primary,
                DT_LEFT,
            );
            painter.text(
                self.r(52.0, 476.0, w - 104.0, 18.0),
                &format!(
                    "{:.1} MiB downloaded  ·  {:.1} MiB uploaded",
                    summary.bytes_downloaded as f64 / 1_048_576.0,
                    summary.bytes_uploaded as f64 / 1_048_576.0
                ),
                self.fonts.label,
                self.palette.on_surface_variant,
                DT_LEFT,
            );
        } else {
            painter.text(
                self.r(52.0, 454.0, 300.0, 20.0),
                "LIVE THROUGHPUT",
                self.fonts.label,
                self.palette.on_surface_variant,
                DT_LEFT,
            );
        }
        let values = self.speed_values();
        let graph_y = if self.speed_summary.is_some() {
            500.0
        } else {
            480.0
        };
        let graph_h = if self.speed_summary.is_some() {
            68.0
        } else {
            88.0
        };
        if values.is_empty() {
            painter.text(
                self.r(52.0, graph_y, w - 104.0, graph_h),
                "Real measurements will appear here",
                self.fonts.body,
                self.palette.on_surface_variant,
                DT_CENTER,
            );
        } else {
            painter.graph(
                self.r(52.0, graph_y, w - 104.0, graph_h),
                &values,
                self.palette.secondary,
                self.palette.secondary_container,
            );
        }

        let y = 606.0;
        let gap = 12.0;
        let card_w = (w - 56.0 - gap * 2.0) / 3.0;
        let idle = self
            .speed_summary
            .as_ref()
            .map(|summary| summary.idle_latency)
            .unwrap_or(self.live_latency);
        let download = self
            .speed_summary
            .as_ref()
            .map(|summary| summary.download_latency)
            .unwrap_or(self.live_latency);
        let upload = self
            .speed_summary
            .as_ref()
            .map(|summary| summary.upload_latency)
            .unwrap_or(self.live_latency);
        self.latency_card(
            painter,
            self.r(28.0, y, card_w, (h - y - 58.0).max(92.0)),
            "IDLE LATENCY",
            idle,
            self.palette.primary,
        );
        self.latency_card(
            painter,
            self.r(28.0 + card_w + gap, y, card_w, (h - y - 58.0).max(92.0)),
            "DOWNLOAD LATENCY",
            download,
            self.palette.secondary,
        );
        self.latency_card(
            painter,
            self.r(
                28.0 + (card_w + gap) * 2.0,
                y,
                card_w,
                (h - y - 58.0).max(92.0),
            ),
            "UPLOAD LATENCY",
            upload,
            self.palette.tertiary,
        );
    }

    fn draw_footer(&self, painter: &Painter) {
        let w = self.logical_width();
        let h = self.logical_height();
        painter.line(
            self.s(28.0),
            self.s(h - 46.0),
            self.s(w - 28.0),
            self.s(h - 46.0),
            self.palette.grid,
            1,
        );
        let color = if self.status_error {
            self.palette.error
        } else if self.diagnostic_active || self.speed_active {
            self.palette.warning
        } else {
            self.palette.on_surface_variant
        };
        painter.text(
            self.r(28.0, h - 38.0, w - 360.0, 24.0),
            &self.status,
            self.fonts.body,
            color,
            DT_LEFT,
        );
        painter.text(
            self.r(w - 320.0, h - 38.0, 292.0, 24.0),
            "Windows 10/11  ·  native & standalone",
            self.fonts.label,
            self.palette.on_surface_variant,
            DT_RIGHT,
        );
    }

    fn draw_duration_controls(&self, painter: &Painter, diagnostic: bool) {
        let w = self.logical_width();
        let (down, up, value) = if diagnostic {
            (
                Action::DiagnosticDurationDown,
                Action::DiagnosticDurationUp,
                self.config.diagnostic_duration.as_secs(),
            )
        } else {
            (
                Action::SpeedDurationDown,
                Action::SpeedDurationUp,
                self.config.speed_duration.as_secs(),
            )
        };
        painter.text(
            self.r(w - 492.0, 156.0, 180.0, 18.0),
            "TEST DURATION",
            self.fonts.label,
            self.palette.on_surface_variant,
            DT_LEFT,
        );
        self.draw_button(painter, down, "−", false);
        painter.round_rect(
            self.r(w - 446.0, 184.0, 90.0, 38.0),
            14.0,
            self.palette.surface_variant,
            None,
        );
        painter.text(
            self.r(w - 446.0, 184.0, 90.0, 38.0),
            &format!("{value} s"),
            self.fonts.body,
            self.palette.on_surface,
            DT_CENTER,
        );
        self.draw_button(painter, up, "+", false);
        if diagnostic {
            self.draw_button(
                painter,
                if self.diagnostic_active {
                    Action::CancelDiagnostics
                } else {
                    Action::StartDiagnostics
                },
                if self.diagnostic_active {
                    "Cancel  ■"
                } else {
                    "Start diagnostic  →"
                },
                !self.diagnostic_active,
            );
        } else {
            self.draw_button(
                painter,
                if self.speed_active {
                    Action::CancelSpeed
                } else {
                    Action::StartSpeed
                },
                if self.speed_active {
                    "Cancel  ■"
                } else {
                    "Start speed test  →"
                },
                !self.speed_active,
            );
        }
    }

    fn draw_button(&self, painter: &Painter, action: Action, label: &str, primary: bool) {
        let Some(rect) = self.rect_for(action) else {
            return;
        };
        let hovered = self.hover == Some(action);
        let pressed = self.pressed == Some(action);
        let base = if primary {
            self.palette.primary
        } else if matches!(action, Action::CancelDiagnostics | Action::CancelSpeed) {
            self.palette.secondary_container
        } else {
            self.palette.surface_variant
        };
        let color = if pressed {
            super::theme::mix(base, self.palette.on_surface, 0.16)
        } else if hovered {
            let spring = spring(self.hover_started.elapsed().as_secs_f32() * 5.0);
            super::theme::mix(base, self.palette.on_surface, 0.10 * spring)
        } else {
            base
        };
        painter.round_rect(rect, (rect.h / 2).max(12), color, None);
        let text_color = if primary {
            self.palette.on_primary
        } else {
            self.palette.on_surface
        };
        painter.text(
            rect.inset(self.s(8.0)),
            label,
            self.fonts.body,
            text_color,
            DT_CENTER,
        );
    }

    fn metric_card(&self, painter: &Painter, rect: Rect, content: MetricContent) {
        let MetricContent {
            label,
            value,
            unit,
            subtitle,
            accent,
        } = content;
        let background = if accent == self.palette.tertiary {
            self.palette.tertiary_container
        } else {
            self.palette.surface_container
        };
        painter.round_rect(rect, 22.0, background, None);
        painter.round_rect(
            self.raw_rect(
                rect.x + self.s(18.0),
                rect.y + self.s(18.0),
                self.s(5.0),
                26.0,
            ),
            3.0,
            accent,
            None,
        );
        painter.text(
            self.raw_rect(
                rect.x + self.s(34.0),
                rect.y + self.s(18.0),
                rect.w - self.s(50.0),
                20.0,
            ),
            label,
            self.fonts.label,
            self.palette.on_surface_variant,
            DT_LEFT,
        );
        painter.text(
            self.raw_rect(
                rect.x + self.s(18.0),
                rect.y + self.s(46.0),
                rect.w - self.s(36.0),
                48.0,
            ),
            &value,
            self.fonts.display,
            accent,
            DT_LEFT,
        );
        painter.text(
            self.raw_rect(
                rect.x + self.s(20.0),
                rect.y + self.s(94.0),
                rect.w - self.s(40.0),
                18.0,
            ),
            &format!("{unit}  ·  {subtitle}"),
            self.fonts.label,
            self.palette.on_surface_variant,
            DT_LEFT,
        );
    }

    fn small_stat(&self, painter: &Painter, rect: Rect, label: &str, value: &str, accent: u32) {
        painter.round_rect(rect, 20.0, self.palette.surface_container, None);
        painter.text(
            self.raw_rect(
                rect.x + self.s(16.0),
                rect.y + self.s(14.0),
                rect.w - self.s(32.0),
                18.0,
            ),
            label,
            self.fonts.label,
            self.palette.on_surface_variant,
            DT_LEFT,
        );
        painter.text(
            self.raw_rect(
                rect.x + self.s(16.0),
                rect.y + self.s(42.0),
                rect.w - self.s(32.0),
                42.0,
            ),
            value,
            self.fonts.headline,
            accent,
            DT_LEFT,
        );
    }

    fn latency_card(
        &self,
        painter: &Painter,
        rect: Rect,
        label: &str,
        stats: LatencyStats,
        accent: u32,
    ) {
        painter.round_rect(rect, 20.0, self.palette.surface_container, None);
        painter.text(
            self.raw_rect(
                rect.x + self.s(16.0),
                rect.y + self.s(12.0),
                rect.w - self.s(32.0),
                18.0,
            ),
            label,
            self.fonts.label,
            self.palette.on_surface_variant,
            DT_LEFT,
        );
        painter.text(
            self.raw_rect(
                rect.x + self.s(16.0),
                rect.y + self.s(34.0),
                rect.w - self.s(32.0),
                36.0,
            ),
            &format!("{} ms", optional_number(stats.avg_ms, 1)),
            self.fonts.headline,
            accent,
            DT_LEFT,
        );
        painter.text(
            self.raw_rect(
                rect.x + self.s(16.0),
                rect.y + self.s(72.0),
                rect.w - self.s(32.0),
                18.0,
            ),
            &format!(
                "Jitter {} ms  ·  Loss {:.1}%",
                optional_number(stats.jitter_ms, 1),
                stats.loss_percent
            ),
            self.fonts.label,
            self.palette.on_surface_variant,
            DT_LEFT,
        );
    }

    fn rect_for(&self, action: Action) -> Option<Rect> {
        self.action_rects()
            .into_iter()
            .find_map(|(candidate, rect)| (candidate == action).then_some(rect))
    }

    fn current_latency(&self) -> LatencyStats {
        self.diagnostic_summary
            .as_ref()
            .map(|summary| summary.stats)
            .or_else(|| self.diagnostic_samples.last().map(|sample| sample.stats))
            .unwrap_or(self.live_latency)
    }

    fn diagnostic_values(&self) -> Vec<f64> {
        self.diagnostic_samples
            .iter()
            .filter_map(|sample| sample.rtt_ms)
            .collect()
    }

    fn speed_values(&self) -> Vec<f64> {
        self.speed_samples
            .iter()
            .map(|sample| sample.mbps)
            .filter(|value| *value > 0.0)
            .collect()
    }

    fn speed_progress(&self) -> f32 {
        if self.speed_summary.is_some() || self.speed_phase == SpeedPhase::Complete {
            return 1.0;
        }
        if !self.speed_active {
            return 0.0;
        }
        let phase_progress = self
            .speed_samples
            .last()
            .map(|sample| {
                (sample.elapsed.as_secs_f64() / self.config.speed_duration.as_secs_f64())
                    .clamp(0.0, 1.0) as f32
            })
            .unwrap_or(0.0);
        let waiting_motion = (self.animation_started.elapsed().as_secs_f32() * 2.4)
            .sin()
            .abs()
            * 0.025;
        let has_samples = !self.speed_samples.is_empty();
        match self.speed_phase {
            SpeedPhase::Preparing => 0.03 + waiting_motion,
            SpeedPhase::IdleLatency => {
                0.08 + phase_progress * 0.10 + if has_samples { 0.0 } else { waiting_motion }
            }
            SpeedPhase::Download => {
                0.18 + phase_progress * 0.47 + if has_samples { 0.0 } else { waiting_motion }
            }
            SpeedPhase::Upload => {
                0.65 + phase_progress * 0.30 + if has_samples { 0.0 } else { waiting_motion }
            }
            SpeedPhase::Complete => 1.0,
            SpeedPhase::Cancelled | SpeedPhase::Failed => 0.0,
        }
    }

    fn logical_width(&self) -> f32 {
        self.width as f32 / self.scale
    }

    fn logical_height(&self) -> f32 {
        self.height as f32 / self.scale
    }

    fn s(&self, value: f32) -> i32 {
        (value * self.scale).round() as i32
    }

    fn raw_rect(&self, x: i32, y: i32, w: i32, h: f32) -> Rect {
        Rect::new(x, y, w, self.s(h))
    }

    fn r(&self, x: f32, y: f32, w: f32, h: f32) -> Rect {
        Rect::new(self.s(x), self.s(y), self.s(w), self.s(h))
    }
}

fn spring(value: f32) -> f32 {
    if value >= 1.0 {
        1.0
    } else {
        1.0 - (-6.0 * value).exp() * (10.0 * value).cos()
    }
}

fn push_bounded<T>(values: &mut Vec<T>, value: T, limit: usize) {
    if values.len() == limit {
        values.remove(0);
    }
    values.push(value);
}

fn optional_number(value: Option<f64>, precision: usize) -> String {
    value
        .filter(|value| value.is_finite())
        .map(|value| format!("{value:.precision$}"))
        .unwrap_or_else(|| "—".into())
}

fn number_or_dash(value: f64, precision: usize) -> String {
    if value > 0.0 && value.is_finite() {
        format!("{value:.precision$}")
    } else {
        "—".into()
    }
}
