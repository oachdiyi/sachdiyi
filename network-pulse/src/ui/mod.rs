mod app;
mod draw;
mod theme;

use crate::net::windows::WindowsBackend;
use crate::service::Service;
use app::App;
use std::ffi::c_void;
use std::mem::{size_of, zeroed};
use std::ptr::{null, null_mut};
use std::sync::{mpsc, Arc};
use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows_sys::Win32::Graphics::Gdi::{
    BeginPaint, EndPaint, InvalidateRect, UpdateWindow, PAINTSTRUCT,
};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::HiDpi::{
    GetDpiForWindow, SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    ReleaseCapture, SetCapture, TrackMouseEvent, TME_LEAVE, TRACKMOUSEEVENT,
};
use windows_sys::Win32::UI::WindowsAndMessaging::*;

const WM_MOUSELEAVE: u32 = 0x02a3;

pub fn run() {
    unsafe {
        SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        let instance = GetModuleHandleW(null());
        let class_name = wide("NetworkPulse.NativeWindow");
        let window_name = wide("Netpulse — Network intelligence");
        let window_class = WNDCLASSW {
            style: CS_HREDRAW | CS_VREDRAW | CS_DBLCLKS,
            lpfnWndProc: Some(window_proc),
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: instance,
            hIcon: null_mut(),
            hCursor: LoadCursorW(null_mut(), IDC_ARROW),
            hbrBackground: null_mut(),
            lpszMenuName: null(),
            lpszClassName: class_name.as_ptr(),
        };
        if RegisterClassW(&window_class) == 0 {
            fatal("Could not register the Netpulse window class.");
            return;
        }

        let (sender, receiver) = mpsc::channel();
        let service = Service::new(Arc::new(WindowsBackend::new()));
        let app_ptr = Box::into_raw(Box::new(App::new(service, sender, receiver)));
        let hwnd = CreateWindowExW(
            WS_EX_APPWINDOW,
            class_name.as_ptr(),
            window_name.as_ptr(),
            WS_OVERLAPPEDWINDOW | WS_VISIBLE,
            CW_USEDEFAULT,
            CW_USEDEFAULT,
            1180,
            820,
            null_mut(),
            null_mut(),
            instance,
            app_ptr as *const c_void,
        );
        if hwnd.is_null() {
            drop(Box::from_raw(app_ptr));
            fatal("Could not create the Netpulse window.");
            return;
        }
        (*app_ptr).start_discovery();
        (*app_ptr).update_timer();
        ShowWindow(hwnd, SW_SHOW);
        UpdateWindow(hwnd);

        let mut message: MSG = zeroed();
        while GetMessageW(&mut message, null_mut(), 0, 0) > 0 {
            TranslateMessage(&message);
            DispatchMessageW(&message);
        }
    }
}

unsafe extern "system" fn window_proc(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    if message == WM_NCCREATE {
        let create = lparam as *mut CREATESTRUCTW;
        if create.is_null() || (*create).lpCreateParams.is_null() {
            return 0;
        }
        let app = (*create).lpCreateParams as *mut App;
        SetWindowLongPtrW(hwnd, GWLP_USERDATA, app as isize);
        (*app).hwnd = hwnd;
        return 1;
    }

    let app_ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut App;
    if app_ptr.is_null() {
        return DefWindowProcW(hwnd, message, wparam, lparam);
    }
    let app = &mut *app_ptr;
    match message {
        WM_CLOSE => {
            DestroyWindow(hwnd);
            0
        }
        WM_DESTROY => {
            app.cancel_all();
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
            drop(Box::from_raw(app_ptr));
            PostQuitMessage(0);
            0
        }
        WM_PAINT => {
            let mut paint: PAINTSTRUCT = zeroed();
            let hdc = BeginPaint(hwnd, &mut paint);
            app.paint(hdc);
            EndPaint(hwnd, &paint);
            0
        }
        WM_TIMER => {
            app.poll_events();
            InvalidateRect(hwnd, null(), 0);
            0
        }
        WM_SIZE => {
            resize_app(app, hwnd);
            InvalidateRect(hwnd, null(), 0);
            0
        }
        WM_DPICHANGED => {
            let suggested = lparam as *const RECT;
            if !suggested.is_null() {
                SetWindowPos(
                    hwnd,
                    null_mut(),
                    (*suggested).left,
                    (*suggested).top,
                    (*suggested).right - (*suggested).left,
                    (*suggested).bottom - (*suggested).top,
                    SWP_NOZORDER | SWP_NOACTIVATE,
                );
            }
            resize_app(app, hwnd);
            InvalidateRect(hwnd, null(), 0);
            0
        }
        WM_GETMINMAXINFO => {
            let info = lparam as *mut MINMAXINFO;
            if !info.is_null() {
                (*info).ptMinTrackSize = POINT {
                    x: (960.0 * app.scale) as i32,
                    y: (760.0 * app.scale) as i32,
                };
            }
            0
        }
        WM_SETTINGCHANGE => {
            app.refresh_theme();
            InvalidateRect(hwnd, null(), 0);
            0
        }
        WM_ERASEBKGND => 1,
        WM_MOUSEMOVE => {
            let (x, y) = mouse_position(lparam);
            if app.mouse_move(x, y) {
                InvalidateRect(hwnd, null(), 0);
            }
            let mut track = TRACKMOUSEEVENT {
                cbSize: size_of::<TRACKMOUSEEVENT>() as u32,
                dwFlags: TME_LEAVE,
                hwndTrack: hwnd,
                dwHoverTime: 0,
            };
            TrackMouseEvent(&mut track);
            0
        }
        WM_MOUSELEAVE => {
            app.mouse_leave();
            InvalidateRect(hwnd, null(), 0);
            0
        }
        WM_LBUTTONDOWN => {
            let (x, y) = mouse_position(lparam);
            if app.mouse_down(x, y).is_some() {
                SetCapture(hwnd);
            }
            InvalidateRect(hwnd, null(), 0);
            0
        }
        WM_LBUTTONUP => {
            let (x, y) = mouse_position(lparam);
            ReleaseCapture();
            if let Some(action) = app.mouse_up(x, y) {
                app.activate(action);
            }
            InvalidateRect(hwnd, null(), 0);
            0
        }
        WM_KEYDOWN => {
            app.key_down(wparam as u16);
            InvalidateRect(hwnd, null(), 0);
            0
        }
        WM_SETCURSOR => {
            let cursor = if app.hover.is_some() {
                IDC_HAND
            } else {
                IDC_ARROW
            };
            SetCursor(LoadCursorW(null_mut(), cursor));
            1
        }
        _ => DefWindowProcW(hwnd, message, wparam, lparam),
    }
}

unsafe fn resize_app(app: &mut App, hwnd: HWND) {
    let mut rect: RECT = zeroed();
    GetClientRect(hwnd, &mut rect);
    app.resize(
        rect.right - rect.left,
        rect.bottom - rect.top,
        GetDpiForWindow(hwnd),
    );
}

fn mouse_position(lparam: LPARAM) -> (i32, i32) {
    let x = (lparam & 0xffff) as u16 as i16 as i32;
    let y = ((lparam >> 16) & 0xffff) as u16 as i16 as i32;
    (x, y)
}

fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(std::iter::once(0)).collect()
}

fn fatal(message: &str) {
    let text = wide(message);
    let title = wide("Netpulse");
    unsafe {
        MessageBoxW(
            null_mut(),
            text.as_ptr(),
            title.as_ptr(),
            MB_OK | MB_ICONERROR,
        );
    }
}
