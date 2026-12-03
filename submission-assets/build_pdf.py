"""Build the RouteWitness review PDF from published proof values and screenshots."""

from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = HERE / "RouteWitness_Primus_Builder_Submission.pdf"
SITE = "https://routewitness.vercel.app/"
REPO = "https://github.com/alaminvyn/routewitness-primus"
W, H = A4
LEFT, RIGHT = 43, W - 43
INK = colors.HexColor("#142334")
MUTED = colors.HexColor("#46586a")
LINE = colors.HexColor("#d7e1eb")
PAPER = colors.HexColor("#f6f9fc")
BLUE = colors.HexColor("#235487")
NAVY = colors.HexColor("#142338")
LIGHT = colors.HexColor("#c9dcfa")
C = canvas.Canvas(str(OUT), pagesize=A4, pageCompression=1)
C.setTitle("RouteWitness — Primus Builder Submission")
C.setAuthor("RouteWitness")
C.setSubject("Verifiable trade execution benchmark")

def text(value, x, top, width, *, size=10, leading=15, color=INK, bold=False):
    style = ParagraphStyle(
        "body", fontName="Helvetica-Bold" if bold else "Helvetica",
        fontSize=size, leading=leading, textColor=color, alignment=TA_LEFT,
        spaceAfter=0, allowWidows=0, allowOrphans=0,
    )
    p = Paragraph(value, style)
    _, height = p.wrap(width, H)
    p.drawOn(C, x, top - height)
    return top - height

def rule(y):
    C.setStrokeColor(LINE)
    C.line(LEFT, y, RIGHT, y)

def footer(page):
    rule(44)
    text("ROUTEWITNESS  /  PRIMUS BUILDER SUBMISSION", LEFT, 33, 345, size=8, leading=10, color=MUTED, bold=True)
    text(f"{page} / 3", RIGHT - 25, 33, 25, size=8, leading=10, color=MUTED)
    C.showPage()

def heading(label, title, subtitle):
    text(label, LEFT, H - 49, RIGHT - LEFT, size=9, leading=12, color=BLUE, bold=True)
    text(title, LEFT, H - 70, RIGHT - LEFT, size=28, leading=33, bold=True)
    y = text(subtitle, LEFT, H - 119, RIGHT - LEFT, size=11, leading=16, color=MUTED)
    return y - 23

def section(title, body, y):
    y = text(title, LEFT, y, RIGHT - LEFT, size=13, leading=17, bold=True)
    return text(body, LEFT, y - 5, RIGHT - LEFT, size=10.2, leading=15.2, color=MUTED) - 18

def link(label, url, x, y):
    return text(f'<link href="{url}" color="#235487"><u>{label}</u></link>', x, y, RIGHT - x,
                size=10, leading=15, bold=True)

def image_fit(path, x, top, max_width, max_height):
    source = ImageReader(str(path))
    iw, ih = source.getSize()
    scale = min(max_width / iw, max_height / ih)
    dw, dh = iw * scale, ih * scale
    C.drawImage(source, x, top - dh, width=dw, height=dh, mask="auto")
    return top - dh

def proof_row(y, name, depth, when, status, url, replay):
    C.setFillColor(PAPER)
    C.roundRect(LEFT, y - 73, RIGHT - LEFT, 73, 9, fill=1, stroke=0)
    text(name, LEFT + 12, y - 10, 105, size=13, leading=16, bold=True)
    text(depth, LEFT + 131, y - 11, 116, size=10, leading=13, color=INK, bold=True)
    text(when, LEFT + 268, y - 11, 170, size=10, leading=13, color=MUTED)
    text(status, LEFT + 12, y - 31, RIGHT - LEFT - 24, size=10, leading=14, color=MUTED)
    link("Original proof", url, LEFT + 12, y - 51)
    link("Receipt with replayable estimate", replay, LEFT + 116, y - 51)

# Page 1
C.setFillColor(NAVY)
C.rect(0, H - 257, W, 257, fill=1, stroke=0)
C.drawImage(str(ROOT / "public/routewitness-logo.png"), LEFT, H - 96, width=38, height=38, mask="auto")
text("PRIMUS BUILDER SUBMISSION   /   03 DECEMBER 2026", LEFT + 49, H - 70, 445,
     size=9, leading=12, color=LIGHT, bold=True)
text("RouteWitness", LEFT, H - 117, RIGHT - LEFT, size=45, leading=53, color=colors.white, bold=True)
text("Verifiable trade execution benchmark", LEFT, H - 177, 505, size=18, leading=24, color=LIGHT)
text("Verify the market. Validate the execution estimate.", LEFT, H - 212, 500,
     size=11, leading=15, color=colors.white)
y = section("The problem", "An execution calculator can estimate slippage from an order book, but a reviewer still needs a way to check where those levels came from. RouteWitness carries market provenance through to a portable estimate that can be verified independently.", H - 284)
y = section("What RouteWitness adds", "The official narrow-depth pattern becomes a two-venue benchmark with 20 signed levels per side on Binance, three on Kraken, exact fixed-point order fills, and original proof plus calculation in a single wallet-free receipt.", y)
text("LIVE PRODUCTION PROOFS  /  BTC-USDT SPOT", LEFT, y - 2, 500, size=9, leading=12, color=BLUE, bold=True)
proof_row(y - 22, "Binance", "20 per side", "05:00:36.639 UTC",
          "Production verified. The 0.50 BTC illustrative buy filled completely.",
          REPO + "/blob/main/evidence/binance-production-attestation.json",
          REPO + "/blob/main/evidence/binance-production-receipt.json")
proof_row(y - 103, "Kraken", "3 per side", "05:05:41.837 UTC",
          "Production verified. The 0.50 BTC illustrative buy filled 0.42 BTC.",
          REPO + "/blob/main/evidence/kraken-production-attestation.json",
          REPO + "/blob/main/evidence/kraken-production-receipt.json")
link("Open the reviewer workspace", SITE, LEFT, 86)
link("Browse source and evidence", REPO, LEFT + 234, 86)
footer(1)

# Page 2
y = heading("IMPLEMENTATION", "From exchange depth to receipt",
            "The pipeline treats signed market data, user inputs and calculation results as distinct inputs to verification.")
y = section("1. Capture and authenticate", "A server-side Node.js function calls the pinned Primus Core SDK 0.3.9 using native MPC-TLS. It can request only the two public BTC/USDT depth endpoints. Before publication, the SDK verifies the attestation and the application checks the signed URL, market, field paths, conditions and production signer.", y)
y = section("2. Walk the signed book", "Buys consume asks from the lowest price. Sells consume bids from the highest price. Each fill takes the smaller of remaining size and the signed level quantity. An integer accumulator retains 16 decimal places of quote notional. The average price divides this sum by filled BTC. Slippage is measured against midpoint, and fees use the stated basis-point assumption.", y)
y = section("3. Replay the exact calculation", "The receipt contains the original attestation, authenticated depth, signed time, hypothetical order, fee, algorithm version and outputs. The browser and CLI recover the trusted signer and recompute the quote. Editing a signed price or quantity fails verification. Editing a derived result fails replay.", y)
y = section("4. Bound live usage", "The Vercel Hobby function keeps the Primus credentials server-side. A private Blob ledger coordinates a single capture at a time with a venue cooldown, an hourly cap, a total attempt cap and cache reuse. The production concurrency test returned one successful capture and one HTTP 429. Anonymous reviewers can verify saved evidence.", y)
y = section("Timestamp and comparison limits", "The Primus timestamp identifies the attestation. Binance provides a sequence ID. Kraken provides per-level timestamps. These proofs cannot align exchange snapshot clocks, so the app withholds venue rankings. Verified depth is finite and residual quantity remains unfilled.", y)
link("Verification and trust model", REPO + "/blob/main/docs/TRUST_MODEL.md", LEFT, y - 2)
link("Live test report", REPO + "/blob/main/docs/TEST_REPORT.md", LEFT + 240, y - 2)
footer(2)

# Page 3
y = heading("REVIEWER HANDOFF", "Verify it yourself",
            "Start with the public workspace or download either saved receipt. No wallet or developer credentials are needed.")
for index, item in enumerate([
    "Select Binance or Kraken and set hypothetical size, direction and fee. For help, open <b>How to use RouteWitness</b>.",
    "Download a receipt and import it in the Evidence section. Check that both the signature and replay pass.",
    "Change a derived total in a copy and import it again. The independent replay rejects the change.",
], start=1):
    y = text(f"<b>{index}.</b> {item}", LEFT, y, RIGHT - LEFT, size=10.2, leading=15, color=MUTED) - 7
rule(y - 3)
text("DESKTOP  /  1920 PX", LEFT, y - 15, 310, size=8.5, leading=12, color=BLUE, bold=True)
text("MOBILE  /  360 PX", RIGHT - 118, y - 15, 118, size=8.5, leading=12, color=BLUE, bold=True)
desktop_bottom = image_fit(HERE / "desktop.png", LEFT, y - 34, 361, 340)
mobile_bottom = image_fit(HERE / "mobile-360.png", RIGHT - 118, y - 34, 118, 340)
y = min(desktop_bottom, mobile_bottom) - 12
y = text("This release estimates hypothetical fills. It carries no trade, custody or account permissions. Builder reference: supplied official November 26 announcement. Newer announcements and current eligibility could not be verified.",
         LEFT, y, RIGHT - LEFT, size=9.2, leading=13, color=MUTED) - 6
link("Open reviewer guide", REPO + "/blob/main/docs/REVIEWER_GUIDE.md", LEFT, y)
link("Open final audit", REPO + "/blob/main/docs/FINAL_AUDIT.md", LEFT + 222, y)
footer(3)
C.save()
