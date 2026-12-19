from pathlib import Path
import struct
import zlib

ROOT = Path(__file__).resolve().parents[1]


def inside_polygon(x, y, points):
    inside = False
    previous = points[-1]
    for current in points:
        x1, y1 = previous
        x2, y2 = current
        if (y1 > y) != (y2 > y):
            crossing = (x2 - x1) * (y - y1) / (y2 - y1) + x1
            if x < crossing:
                inside = not inside
        previous = current
    return inside


def render(size):
    scale = 4
    dimension = size * scale
    pixels = [[(0, 0, 0, 0) for _ in range(dimension)] for _ in range(dimension)]
    radius = dimension * 0.23
    plane = [(0.18, 0.43), (0.84, 0.16), (0.65, 0.84), (0.43, 0.57)]
    fold = [(0.43, 0.57), (0.84, 0.16), (0.18, 0.43), (0.39, 0.52)]
    tail = [(0.43, 0.57), (0.45, 0.78), (0.55, 0.64)]
    for y in range(dimension):
        for x in range(dimension):
            px = (x + 0.5) / dimension
            py = (y + 0.5) / dimension
            dx = max(radius - x, 0, x - (dimension - radius))
            dy = max(radius - y, 0, y - (dimension - radius))
            if dx * dx + dy * dy > radius * radius:
                continue
            blend = (px + py) / 2
            color = (int(36 + 20 * blend), int(129 + 55 * blend), int(204 + 35 * blend), 255)
            if inside_polygon(px, py, plane):
                color = (255, 255, 255, 255)
            if inside_polygon(px, py, fold):
                color = (208, 231, 255, 255)
            if inside_polygon(px, py, tail):
                color = (255, 255, 255, 255)
            pixels[y][x] = color
    output = []
    for y in range(size):
        row = []
        for x in range(size):
            samples = [pixels[y * scale + sy][x * scale + sx] for sy in range(scale) for sx in range(scale)]
            row.append(tuple(sum(sample[channel] for sample in samples) // len(samples) for channel in range(4)))
        output.append(row)
    return output


def chunk(kind, data):
    return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xffffffff)


def write_png(path, pixels):
    size = len(pixels)
    raw = b''.join(b'\x00' + b''.join(bytes(pixel) for pixel in row) for row in pixels)
    data = b'\x89PNG\r\n\x1a\n'
    data += chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
    data += chunk(b'IDAT', zlib.compress(raw, 9))
    data += chunk(b'IEND', b'')
    path.write_bytes(data)


for icon_size in (16, 32, 48, 128):
    write_png(ROOT / 'icons' / f'icon-{icon_size}.png', render(icon_size))
