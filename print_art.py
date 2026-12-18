"""Render the customer's individual vector print. All labels come from validated server IDs."""

from html import escape
from math import cos, sin
from random import Random


def artwork(order, payment, edition):
    rng = Random(payment)
    paper = "#f4f0db"
    ink = "#101d1a"
    phase = rng.uniform(0.3, 1.6)
    paths = []
    for j in range(126):
        mid = 950 + j * 4.6
        points = []
        for x in range(-40, 1260, 6):
            t = x / 1200
            p = j / 125
            height = (
                cos(t * 7 + phase + p * 6) * 125
                + sin(t * 11 + phase - p * 5) * 77
                + cos(t * 19 + p * 3) * 32
            )
            y = mid + height * (0.98 - 0.47 * p)
            points.append(f"{x},{y:.1f}")
        paths.append(
            f'<path d="M{" ".join(points)} L1260 1540H-40Z" fill="{ink}" stroke="#c9ffaf" stroke-width="2.4"/>'
        )
    dots = "".join(
        f'<circle cx="{rng.randrange(5, 1195)}" cy="{rng.randrange(0, 900)}" r="{rng.random() ** 4 * 2.5 + 0.3:.2f}" fill="{paper}" opacity=".73"/>'
        for i in range(360)
    )
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1320 1840" width="1320" height="1840">
    <title>Tidal Study / {escape(edition)}</title><desc>Devnet print for {escape(order)}. Fiber invoice {escape(payment)}</desc>
    <rect width="1320" height="1840" fill="{paper}"/>
    <svg x="60" y="60" width="1200" height="1480" overflow="hidden">
    <defs><linearGradient id="sun" x2="0" y2="1"><stop stop-color="#ff7746"/><stop offset="1" stop-color="#ffd09e"/></linearGradient>
    <pattern id="screen" width="3" height="8" patternUnits="userSpaceOnUse"><rect width="3" height="2" fill="{ink}" opacity=".3"/></pattern></defs>
    <rect width="1200" height="1480" fill="{ink}"/>{dots}
    <circle cx="600" cy="650" r="418" fill="url(#sun)"/><circle cx="600" cy="650" r="418" fill="url(#screen)"/>
    {"".join(paths)}</svg>
    <g fill="{ink}"><text x="52" y="1700" font-family="Arial,sans-serif" font-weight="700" font-size="144" letter-spacing="-10">Tidal Study</text>
    <text x="1260" y="1692" font-family="monospace" font-size="30" text-anchor="end">ED. {escape(edition)}</text>
    <path stroke="{ink}" stroke-width="2" d="M60 1740H1260"/>
    <text x="60" y="1790" font-family="monospace" font-size="22">OFFSET PRESS   /   FIBER DEVNET</text>
    <text x="1260" y="1790" font-family="monospace" font-size="22" text-anchor="end">{escape(order)}</text></g></svg>'''
