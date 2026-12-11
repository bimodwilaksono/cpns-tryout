import PDFDocument from "pdfkit";
import type { ResultSectionSummary, ResultSummary } from "./results.server";

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN_X = 45;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;

const COLOR_PINE = "#174C40";
const COLOR_INK = "#1C2B26";
const COLOR_MUTED = "#4F5E59";
const COLOR_SURFACE = "#F3F5F2";
const COLOR_BORDER = "#D5DDD9";
const COLOR_SUCCESS = "#15633E";
const COLOR_WARNING = "#9A3412";
const COLOR_WHITE = "#FFFFFF";

const WIB_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const WIB_TIME_ONLY_FORMATTER = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatWibDateTime(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  return WIB_DATE_TIME_FORMATTER.format(date).replace(/\./g, ":");
}

function formatWibTimeOnly(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  return WIB_TIME_ONLY_FORMATTER.format(date).replace(/\./g, ":");
}

function formatDurationHms(totalSeconds: number): string {
  const clamped = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  return [hours, minutes, seconds]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

function formatRegulationLabel(code: string): string {
  if (code.toUpperCase() === "KEPMENPANRB-674-2026") {
    return "KepmenPANRB 674/2026";
  }
  return code;
}

function formatFinishReason(reason: ResultSummary["finishReason"]): string {
  return reason === "TIME_EXPIRED"
    ? "Otomatis saat waktu habis"
    : "Dikumpulkan peserta";
}

function formatAssessmentStatus(summary: ResultSummary): {
  label: string;
  color: string;
} {
  if (summary.assessment === "MET") {
    return {
      label: "Memenuhi Seluruh Ambang Batas Latihan",
      color: COLOR_SUCCESS,
    };
  }
  if (summary.assessment === "NOT_MET") {
    return {
      label: "Belum Memenuhi Ambang Batas Latihan",
      color: COLOR_WARNING,
    };
  }
  return {
    label: "Ambang Batas Dinamis (Tidak Dievaluasi Secara Statis)",
    color: COLOR_INK,
  };
}

function formatSectionDetails(sec: ResultSectionSummary): string {
  if (sec.section === "TKP") {
    return `Terjawab: ${sec.answeredCount} · Kosong: ${sec.blankCount}`;
  }
  return `Benar: ${sec.correctCount ?? 0} · Salah: ${sec.wrongCount ?? 0} · Kosong: ${sec.blankCount}`;
}

export async function generateResultPdfBuffer(
  summary: ResultSummary
): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "A4",
    margins: { top: 0, bottom: 0, left: 0, right: 0 },
    autoFirstPage: true,
    info: {
      Title: `Ringkasan Hasil Tryout - ${summary.packageTitle}`,
      Author: "TryoutCPNS",
      Subject: `Ringkasan Hasil Tryout SKD (${summary.shortId})`,
    },
  });

  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));

  const endPromise = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  // 1. Top Header Bar (#174C40)
  const headerHeight = 64;
  doc.rect(0, 0, PAGE_WIDTH, headerHeight).fill(COLOR_PINE);

  doc
    .font("Helvetica-Bold")
    .fontSize(16)
    .fillColor(COLOR_WHITE)
    .text("TryoutCPNS", MARGIN_X, 22, { lineBreak: false });

  doc
    .font("Helvetica-Bold")
    .fontSize(11)
    .fillColor(COLOR_WHITE)
    .text("RINGKASAN HASIL TRYOUT SKD", MARGIN_X, 25, {
      width: CONTENT_WIDTH,
      align: "right",
      lineBreak: false,
    });

  let y = headerHeight + 24;

  // 2. Metadata Block
  const participantText =
    summary.participantName &&
    summary.participantName !== summary.participantEmail
      ? `${summary.participantName} (${summary.participantEmail})`
      : summary.participantEmail || summary.participantName;

  const startedMs = Date.parse(summary.startedAt);
  const completedMs = Date.parse(summary.completedAt);
  const usedSeconds =
    Number.isFinite(startedMs) && Number.isFinite(completedMs)
      ? Math.min(
          summary.durationSeconds,
          Math.max(0, Math.round((completedMs - startedMs) / 1000))
        )
      : summary.durationSeconds;

  const timeRangeText = `${formatWibDateTime(summary.startedAt)} - ${formatWibTimeOnly(summary.completedAt)} WIB`;
  const durationText = `Durasi digunakan: ${formatDurationHms(usedSeconds)} dari ${formatDurationHms(summary.durationSeconds)}`;

  const metaRows: Array<{ label: string; value: string }> = [
    { label: "Peserta", value: participantText },
    {
      label: "Paket",
      value: `${summary.packageTitle} (v${summary.packageSemver})`,
    },
    { label: "ID Percobaan", value: summary.shortId },
    {
      label: "Jalur / Aturan",
      value: `${summary.ruleProfileLabel} · ${formatRegulationLabel(summary.regulationCode)}`,
    },
    { label: "Waktu", value: `${timeRangeText} · ${durationText}` },
    {
      label: "Penyelesaian",
      value: formatFinishReason(summary.finishReason),
    },
  ];

  const labelWidth = 98;
  const valueX = MARGIN_X + labelWidth;
  const valueWidth = CONTENT_WIDTH - labelWidth;

  for (const row of metaRows) {
    doc.font("Helvetica-Bold").fontSize(9.5).fillColor(COLOR_MUTED);
    doc.text(row.label, MARGIN_X, y, { width: labelWidth - 6 });

    doc.font("Helvetica").fontSize(9.5).fillColor(COLOR_INK);
    const valueHeight = doc.heightOfString(row.value, { width: valueWidth });
    doc.text(row.value, valueX, y, { width: valueWidth });

    y += Math.max(15, valueHeight + 5);
  }

  y += 10;

  // 3. Highlight Box (Total Score + Threshold Verdict)
  const verdict = formatAssessmentStatus(summary);
  const totalThresholdLine =
    summary.totalThreshold !== null
      ? `Ambang batas skor total: ${summary.totalThreshold} (${summary.totalThresholdMet ? "Memenuhi" : "Belum Memenuhi"})`
      : null;

  const boxPadding = 14;
  const boxTextWidth = CONTENT_WIDTH - boxPadding * 2 - 6;

  doc.font("Helvetica-Bold").fontSize(11);
  const verdictHeight = doc.heightOfString(`STATUS: ${verdict.label}`, {
    width: boxTextWidth,
  });

  let noteHeight = 0;
  if (summary.assessment === "NOT_APPLICABLE" && summary.ruleNote) {
    doc.font("Helvetica").fontSize(8.5);
    noteHeight = doc.heightOfString(summary.ruleNote, { width: boxTextWidth }) + 4;
  }

  const thresholdLineHeight = totalThresholdLine ? 14 : 0;
  const boxHeight =
    boxPadding * 2 + 24 + verdictHeight + thresholdLineHeight + noteHeight;

  doc
    .rect(MARGIN_X, y, CONTENT_WIDTH, boxHeight)
    .fillAndStroke(COLOR_SURFACE, COLOR_BORDER);
  doc.rect(MARGIN_X, y, 4, boxHeight).fill(COLOR_PINE);

  let boxY = y + boxPadding;
  doc
    .font("Helvetica-Bold")
    .fontSize(16)
    .fillColor(COLOR_INK)
    .text(
      `SKOR TOTAL: ${summary.totalScore} / ${summary.maxTotalScore}`,
      MARGIN_X + boxPadding + 4,
      boxY,
      { width: boxTextWidth }
    );
  boxY += 24;

  doc
    .font("Helvetica-Bold")
    .fontSize(10.5)
    .fillColor(verdict.color)
    .text(`STATUS: ${verdict.label}`, MARGIN_X + boxPadding + 4, boxY, {
      width: boxTextWidth,
    });
  boxY += verdictHeight + 2;

  if (totalThresholdLine) {
    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor(COLOR_MUTED)
      .text(totalThresholdLine, MARGIN_X + boxPadding + 4, boxY, {
        width: boxTextWidth,
      });
    boxY += 14;
  }

  if (summary.assessment === "NOT_APPLICABLE" && summary.ruleNote) {
    doc
      .font("Helvetica")
      .fontSize(8.5)
      .fillColor(COLOR_MUTED)
      .text(summary.ruleNote, MARGIN_X + boxPadding + 4, boxY + 2, {
        width: boxTextWidth,
      });
  }

  y += boxHeight + 20;

  // 4. Section Breakdown Table (TWK, TIU, TKP)
  doc
    .font("Helvetica-Bold")
    .fontSize(11)
    .fillColor(COLOR_INK)
    .text("Rincian Skor per Bagian", MARGIN_X, y);
  y += 18;

  const cols = [
    { header: "Bagian", width: 58, align: "left" as const },
    { header: "Skor", width: 78, align: "left" as const },
    { header: "Ambang Batas", width: 84, align: "left" as const },
    { header: "Status", width: 102, align: "left" as const },
    { header: "Rincian", width: CONTENT_WIDTH - 322, align: "left" as const },
  ];

  // Table header
  const tableHeaderHeight = 24;
  doc.rect(MARGIN_X, y, CONTENT_WIDTH, tableHeaderHeight).fill(COLOR_PINE);

  let colX = MARGIN_X + 8;
  doc.font("Helvetica-Bold").fontSize(9).fillColor(COLOR_WHITE);
  for (const col of cols) {
    doc.text(col.header, colX, y + 7, {
      width: col.width - 10,
      align: col.align,
      lineBreak: false,
    });
    colX += col.width;
  }
  y += tableHeaderHeight;

  // Table rows
  const rowHeight = 28;
  for (let i = 0; i < summary.sections.length; i += 1) {
    const sec = summary.sections[i];
    const rowBg = i % 2 === 1 ? COLOR_SURFACE : COLOR_WHITE;

    doc
      .rect(MARGIN_X, y, CONTENT_WIDTH, rowHeight)
      .fillAndStroke(rowBg, COLOR_BORDER);

    const thresholdText = sec.threshold !== null ? String(sec.threshold) : "—";
    const statusText =
      sec.thresholdMet === null
        ? "—"
        : sec.thresholdMet
          ? "Memenuhi"
          : "Belum Memenuhi";
    const statusColor =
      sec.thresholdMet === null
        ? COLOR_MUTED
        : sec.thresholdMet
          ? COLOR_SUCCESS
          : COLOR_WARNING;

    const cells = [
      { text: sec.section, bold: true, color: COLOR_INK },
      { text: `${sec.score} / ${sec.maxScore}`, bold: true, color: COLOR_INK },
      { text: thresholdText, bold: false, color: COLOR_INK },
      { text: statusText, bold: true, color: statusColor },
      { text: formatSectionDetails(sec), bold: false, color: COLOR_MUTED },
    ];

    colX = MARGIN_X + 8;
    for (let c = 0; c < cols.length; c += 1) {
      const cell = cells[c];
      doc
        .font(cell.bold ? "Helvetica-Bold" : "Helvetica")
        .fontSize(9)
        .fillColor(cell.color)
        .text(cell.text, colX, y + 9, {
          width: cols[c].width - 10,
          align: cols[c].align,
          lineBreak: false,
        });
      colX += cols[c].width;
    }

    y += rowHeight;
  }

  // 5. Compact Disclaimer Footer (pinned cleanly at bottom of page 1)
  const footerLines = [
    "1. Dokumen ini adalah ringkasan hasil simulasi latihan, bukan dokumen resmi instansi atau jaminan kelulusan CPNS. Kelulusan ke tahap SKB pada seleksi resmi mengikuti peringkat teratas dalam kuota 3x formasi sesuai ketentuan yang berlaku.",
    "2. Pembahasan lengkap setiap soal tersedia di aplikasi web TryoutCPNS pada menu Riwayat Tryout.",
  ];
  const downloadedLine = `Diunduh: ${formatWibDateTime(new Date())} WIB`;

  doc.font("Helvetica").fontSize(8);
  const footerTextHeight =
    doc.heightOfString(footerLines[0], { width: CONTENT_WIDTH }) +
    doc.heightOfString(footerLines[1], { width: CONTENT_WIDTH }) +
    28;

  const footerTop = Math.max(y + 24, PAGE_HEIGHT - 40 - footerTextHeight);

  doc
    .moveTo(MARGIN_X, footerTop)
    .lineTo(MARGIN_X + CONTENT_WIDTH, footerTop)
    .strokeColor(COLOR_BORDER)
    .lineWidth(1)
    .stroke();

  let fy = footerTop + 10;
  doc
    .font("Helvetica-Bold")
    .fontSize(8.5)
    .fillColor(COLOR_INK)
    .text("Catatan:", MARGIN_X, fy);
  fy += 13;

  doc.font("Helvetica").fontSize(8).fillColor(COLOR_MUTED);
  for (const line of footerLines) {
    const h = doc.heightOfString(line, { width: CONTENT_WIDTH });
    doc.text(line, MARGIN_X, fy, { width: CONTENT_WIDTH });
    fy += h + 3;
  }

  doc
    .font("Helvetica")
    .fontSize(8)
    .fillColor(COLOR_MUTED)
    .text(downloadedLine, MARGIN_X, fy + 4, {
      width: CONTENT_WIDTH,
      align: "right",
    });

  doc.end();
  return endPromise;
}
