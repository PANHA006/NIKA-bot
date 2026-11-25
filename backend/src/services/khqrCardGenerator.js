import { Resvg } from '@resvg/resvg-js';

/**
 * បង្កើតរូបភាព KHQR Card ស្តង់ដារជាតិ (ដូចក្នុង Web & Pic 2)
 * @param {object} params - { qrBase64, merchantName, amount, billNumber }
 * @returns {Buffer} PNG Image Buffer
 */
export const generateKhqrCardBuffer = ({
  qrBase64,
  merchantName = 'LuyRiel Merchant',
  amount = 1.0,
  billNumber = 'INV-000',
}) => {
  const width = 520;
  const height = 780;
  const formattedAmount = Number(amount).toFixed(2);

  // ប្រសិនបើ qrBase64 មិនទាន់មាន data URI prefix
  const imageHref = qrBase64.startsWith('data:')
    ? qrBase64
    : `data:image/png;base64,${qrBase64}`;

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <!-- Card Shadow -->
    <filter id="cardShadow" x="-10%" y="-5%" width="120%" height="115%">
      <feDropShadow dx="0" dy="6" stdDeviation="12" flood-color="#000000" flood-opacity="0.08" />
    </filter>
    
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

  <!-- Card Background -->
  <rect x="12" y="12" width="496" height="756" rx="24" fill="#FFFFFF" stroke="#E5E7EB" stroke-width="2" filter="url(#cardShadow)" />

  <!-- Red Header Banner -->
  <rect x="12" y="12" width="496" height="112" fill="#D0021B" clip-path="url(#headerClip)" />

  <!-- KHQR Logo Text in Header -->
  <g transform="translate(180, 42)">
    <text x="80" y="38" text-anchor="middle" font-family="'Arial Black', Impact, sans-serif" font-size="34" font-weight="900" fill="#FFFFFF" letter-spacing="4">
      KHQR
    </text>
  </g>

  <!-- Merchant Name -->
  <text x="50" y="172" font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="20" font-weight="600" fill="#374151">
    ${merchantName}
  </text>

  <!-- Amount -->
  <text x="50" y="222" font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="36" font-weight="800" fill="#111827">
    $ ${formattedAmount}
  </text>

  <!-- Dotted Divider Line -->
  <line x1="45" y1="256" x2="475" y2="256" stroke="#D1D5DB" stroke-width="2.5" stroke-dasharray="8,8" />

  <!-- The Gateway QR Code -->
  <image href="${imageHref}" x="70" y="278" width="380" height="380" preserveAspectRatio="xMidYMid meet" />

  <!-- Center Bakong Emblem Badge -->
  <g transform="translate(260, 468)">
    <circle cx="0" cy="0" r="28" fill="#D0021B" stroke="#FFFFFF" stroke-width="3.5" />
    <!-- White Currency / Bakong emblem symbol -->
    <text x="0" y="9" text-anchor="middle" font-family="system-ui, sans-serif" font-size="24" font-weight="900" fill="#FFFFFF">
      $
    </text>
  </g>

  <!-- Reference / Bill Number at Bottom -->
  <text x="260" y="705" text-anchor="middle" font-family="system-ui, sans-serif" font-size="14" font-weight="500" fill="#9CA3AF" letter-spacing="0.5">
    Ref: ${billNumber}
  </text>
</svg>
`;

  try {
    const resvg = new Resvg(svg, {
      fitTo: { mode: 'width', value: width },
      font: { loadSystemFonts: true },
    });
    const pngData = resvg.render();
    return pngData.asPng();
  } catch (err) {
    console.error('❌ Error generating KHQR Card with resvg:', err);
    // Fallback: convert base64 qr to buffer
    const base64Clean = qrBase64.replace(/^data:image\/\w+;base64,/, '');
    return Buffer.from(base64Clean, 'base64');
  }
};
