import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { logger } from '../utils/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUNDLED_FONT_PATH = path.resolve(__dirname, '../../assets/Roboto-Bold.ttf');


const CANDIDATE_FONT_PATHS = [
  BUNDLED_FONT_PATH,
  'C:\\Windows\\Fonts\\arial.ttf',
  'C:\\Windows\\Fonts\\segoeui.ttf',
  '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
  '/usr/share/fonts/TTF/DejaVuSans.ttf',
];

const CACHED_FONT_FILE = CANDIDATE_FONT_PATHS.find((p) => {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
});

/**
 * បង្កើតរូបភាព KHQR Card ស្តង់ដារជាតិ
 * ប្រើ cached font file + lightweight shadow ដើម្បីកាត់បន្ថយ CPU blocking លើ Event Loop
 * @param {object} params - { qrBase64, merchantName, amount, billNumber }
 * @returns {Buffer} PNG Image Buffer
 */
const escapeXml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export const generateKhqrCardBuffer = ({
  qrBase64,
  merchantName = 'LuyRiel Merchant',
  amount = 1.0,
  billNumber = 'INV-000',
}) => {
  const width = 520;
  const height = 780;
  if (!qrBase64 || typeof qrBase64 !== 'string') return null;
  const formattedAmount = Number(amount).toFixed(2);
  const safeMerchantName = escapeXml(merchantName);
  const safeBillNumber = escapeXml(billNumber);

  // ប្រសិនបើ qrBase64 មិនទាន់មាន data URI prefix
  const rawImageHref = qrBase64.startsWith('data:')
    ? qrBase64
    : `data:image/png;base64,${qrBase64}`;
  const imageHref = escapeXml(rawImageHref);

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <!-- Top Header Clip with right corner cut/accent -->
    <clipPath id="headerClip">
      <path d="
        M 12 36
        A 24 24 0 0 1 36 12
        L 484 12
        A 24 24 0 0 1 508 36
        L 508 100
        L 475 118
        L 12 118
        Z
      " />
    </clipPath>
  </defs>

  <!-- Lightweight Card Shadow (ជំនួស feDropShadow filter ដែលស៊ី CPU ខ្លាំង) -->
  <rect x="14" y="18" width="496" height="756" rx="24" fill="#000000" fill-opacity="0.06" />

  <!-- Card Background -->
  <rect x="12" y="12" width="496" height="756" rx="24" fill="#FFFFFF" stroke="#E5E7EB" stroke-width="2" />

  <!-- Red Header Banner -->
  <rect x="12" y="12" width="496" height="112" fill="#D0021B" clip-path="url(#headerClip)" />

  <!-- KHQR Logo Text in Header -->
  <g transform="translate(180, 42)">
    <text x="80" y="38" text-anchor="middle" font-family="Roboto, DejaVu Sans, Arial, sans-serif" font-size="34" font-weight="900" fill="#FFFFFF" letter-spacing="4">
      KHQR
    </text>
  </g>

  <!-- Merchant Name -->
  <text x="50" y="172" font-family="Roboto, DejaVu Sans, Arial, sans-serif" font-size="20" font-weight="600" fill="#374151">
    ${safeMerchantName}
  </text>

  <!-- Amount -->
  <text x="50" y="222" font-family="Roboto, DejaVu Sans, Arial, sans-serif" font-size="36" font-weight="800" fill="#111827">
    $ ${formattedAmount}
  </text>

  <!-- Dotted Divider Line -->
  <line x1="45" y1="256" x2="475" y2="256" stroke="#D1D5DB" stroke-width="2.5" stroke-dasharray="8,8" />

  <!-- The Gateway QR Code -->
  <image href="${imageHref}" x="70" y="278" width="380" height="380" preserveAspectRatio="xMidYMid meet" />

  <!-- Center Bakong Emblem Badge -->
  <g transform="translate(260, 468)">
    <circle cx="0" cy="0" r="28" fill="#D0021B" stroke="#FFFFFF" stroke-width="3.5" />
    <text x="0" y="9" text-anchor="middle" font-family="Roboto, DejaVu Sans, Arial, sans-serif" font-size="24" font-weight="900" fill="#FFFFFF">
      $
    </text>
  </g>

  <!-- Reference / Bill Number at Bottom -->
  <text x="260" y="705" text-anchor="middle" font-family="Roboto, DejaVu Sans, Arial, sans-serif" font-size="14" font-weight="500" fill="#9CA3AF" letter-spacing="0.5">
    Ref: ${safeBillNumber}
  </text>
</svg>
`;

  try {
    const fontConfig = CACHED_FONT_FILE
      ? { fontFiles: [CACHED_FONT_FILE], loadSystemFonts: false }
      : { loadSystemFonts: true };

    const resvg = new Resvg(svg, {
      fitTo: { mode: 'width', value: width },
      font: fontConfig,
    });
    const pngData = resvg.render();
    return pngData.asPng();
  } catch (err) {
    logger.error({ err }, 'Error generating KHQR card with resvg:');
    const base64Clean = qrBase64.replace(/^data:image\/\w+;base64,/, '');
    return Buffer.from(base64Clean, 'base64');
  }
};
