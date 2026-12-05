(function (root) {
  "use strict";

  const TESSERACT_CDN = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
  const PDFJS_CDN = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js";
  const PDFJS_WORKER_CDN = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";

  const scriptPromises = {};

  function loadScript(src) {
    if (scriptPromises[src]) return scriptPromises[src];
    scriptPromises[src] = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        delete scriptPromises[src];
        reject(new Error(`Falha ao carregar biblioteca externa (${src})`));
      };
      document.head.appendChild(script);
    });
    return scriptPromises[src];
  }

  function stripAccents(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  }

  function dataUrlToUint8Array(dataUrl) {
    const base64 = String(dataUrl).split(",")[1] || "";
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function parseNumericAmount(rawIntDot, rawDecimals) {
    const cleaned = `${String(rawIntDot).replace(/\./g, "")}.${rawDecimals}`;
    const num = Number(cleaned);
    if (!Number.isFinite(num) || num <= 0 || num > 1000000) return NaN;
    return Math.round(num * 100) / 100;
  }

  const STRONG_POSITIVE = [
    "valor pago",
    "valor da transferencia",
    "valor do pix",
    "valor do pagamento",
    "valor total",
    "valor cobrado",
    "valor da compra",
    "voce pagou",
    "voce enviou",
    "total pago",
    "pix enviado",
    "transferencia enviada",
    "pagamento efetuado",
    "pagamento realizado",
    "compra aprovada",
    "valor liquido"
  ];

  const MEDIUM_POSITIVE = [
    "valor",
    "total",
    "quantia",
    "pago",
    "enviado",
    "transferido",
    "pix",
    "pagamento",
    "compra"
  ];

  const STRONG_NEGATIVE = [
    "tarifa",
    "taxa",
    "iof",
    "saldo",
    "limite",
    "troco",
    "desconto",
    "juros",
    "multa",
    "cashback",
    "abatimento",
    "disponivel",
    "fatura",
    "cheque especial"
  ];

  function hasAny(text, list) {
    return list.some((kw) => text.includes(kw));
  }

  function extractDateFromText(rawText) {
    const text = String(rawText || "");

    // 1. Formato numérico DD/MM/AAAA ou DD-MM-AAAA
    const numericMatches = text.matchAll(/\b(\d{2})[\/\-](\d{2})[\/\-](20\d{2})\b/g);
    for (const m of numericMatches) {
      const day = Number(m[1]);
      const month = Number(m[2]);
      const year = Number(m[3]);
      if (day >= 1 && day <= 31 && month >= 1 && month <= 12 && year >= 2020 && year <= 2035) {
        return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      }
    }

    // 2. Formato por extenso: "05 DEZ 2026" ou "05 de dezembro de 2026"
    const monthsMap = {
      jan: "01",
      fev: "02",
      mar: "03",
      abr: "04",
      mai: "05",
      jun: "06",
      jul: "07",
      ago: "08",
      set: "09",
      out: "10",
      nov: "11",
      dez: "12"
    };

    const norm = stripAccents(text);
    const wordMatch = norm.match(
      /\b(\d{1,2})\s+(?:de\s+)?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\.?\s*(?:de\s+|\/\s*)?(20\d{2})\b/
    );
    if (wordMatch) {
      const day = Number(wordMatch[1]);
      const month = monthsMap[wordMatch[2]];
      const year = Number(wordMatch[3]);
      if (day >= 1 && day <= 31 && month && year >= 2020 && year <= 2035) {
        return `${year}-${month}-${String(day).padStart(2, "0")}`;
      }
    }

    return null;
  }

  function extractMethodFromText(rawText) {
    const norm = stripAccents(rawText);
    if (/\bpix\b/.test(norm)) return "Pix";
    if (norm.includes("cartao de debito") || /\bdebito\b/.test(norm)) return "Cartão de Débito";
    if (norm.includes("cartao de credito") || /\bcredito\b/.test(norm)) return "Cartão de Crédito";
    if (/\bted\b|\bdoc\b|transferencia/.test(norm)) return "Transferência";
    return null;
  }

  function parseReceiptText(rawText, goalTargetAmount) {
    const text = String(rawText || "");
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const bestScoreByAmount = new Map();

    const recordCandidate = (amount, score) => {
      if (!Number.isFinite(amount) || amount <= 0) return;
      const prev = bestScoreByAmount.get(amount);
      if (prev === undefined || score > prev) {
        bestScoreByAmount.set(amount, score);
      }
    };

    const patterns = [
      // R$ 1.250,00 | R$ 350,00 | RS 350,00 | R5 350,00 | R$ 350, 00
      {
        regex: /R\s*[\$S58§]\s*(\d{1,3}(?:\.\d{3})*|\d+)\s*,\s*(\d{2})(?!\d)/gi,
        hasCurrency: true
      },
      // R$ 350.00 (OCR trocou vírgula por ponto)
      {
        regex: /R\s*[\$S58§]\s*(\d{1,3}(?:\.\d{3})*|\d+)\.(\d{2})(?!\d)/gi,
        hasCurrency: true
      },
      // 1.250,00 ou 350,00 sem R$ na frente
      {
        regex: /(?<![\d.,])(\d{1,3}(?:\.\d{3})+|\d+),(\d{2})(?!\d)/g,
        hasCurrency: false
      }
    ];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineNorm = stripAccents(line);
      const prevNorm = i > 0 ? stripAccents(lines[i - 1]) : "";
      const nextNorm = i + 1 < lines.length ? stripAccents(lines[i + 1]) : "";

      const lineHasStrongPos = hasAny(lineNorm, STRONG_POSITIVE);
      const lineHasMedPos = hasAny(lineNorm, MEDIUM_POSITIVE);
      const prevHasStrongPos = hasAny(prevNorm, STRONG_POSITIVE);
      const prevHasMedPos = hasAny(prevNorm, MEDIUM_POSITIVE);
      const lineHasNeg = hasAny(lineNorm, STRONG_NEGATIVE);
      const prevHasNeg = hasAny(prevNorm, STRONG_NEGATIVE);

      // Evita confundir linha que é claramente porcentagem (ex: "12,50%")
      for (const { regex, hasCurrency } of patterns) {
        regex.lastIndex = 0;
        let match;
        while ((match = regex.exec(line)) !== null) {
          const afterChar = line[match.index + match[0].length] || "";
          if (afterChar === "%") continue;

          const amount = parseNumericAmount(match[1], match[2]);
          if (!Number.isFinite(amount)) continue;

          let score = hasCurrency ? 55 : 15;

          if (lineHasStrongPos) score += 55;
          else if (prevHasStrongPos) score += 48;
          else if (lineHasMedPos) score += 26;
          else if (prevHasMedPos) score += 20;

          if (nextNorm && hasAny(nextNorm, STRONG_POSITIVE)) {
            score += 10;
          }

          if (lineHasNeg) {
            score -= 85;
          } else if (prevHasNeg && !lineHasStrongPos && !lineHasMedPos) {
            score -= 45;
          }

          if (amount < 1) {
            score -= 35;
          } else {
            score += Math.min(8, Math.log10(amount + 1) * 2);
          }

          if (goalTargetAmount > 0 && amount <= goalTargetAmount * 1.25) {
            score += 12;
          }

          recordCandidate(amount, score);
        }
      }
    }

    const ranked = Array.from(bestScoreByAmount.entries())
      .map(([amount, score]) => ({ amount, score }))
      .sort((a, b) => b.score - a.score || b.amount - a.amount);

    const best = ranked.length > 0 && ranked[0].score > 0 ? ranked[0].amount : null;
    const candidates = ranked.slice(0, 4).map((item) => item.amount);

    return {
      amount: best,
      candidates,
      date: extractDateFromText(text),
      method: extractMethodFromText(text),
      rawText: text
    };
  }

  // Pré-processamento de imagem: escala ideal + inversão automática para modo escuro + contraste
  function prepareImageCanvas(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        const MIN_WIDTH = 1000;
        const MAX_WIDTH = 1800;

        if (width < MIN_WIDTH) {
          const ratio = Math.min(2.2, MIN_WIDTH / Math.max(width, 1));
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        } else if (width > MAX_WIDTH) {
          const ratio = MAX_WIDTH / width;
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        try {
          const imageData = ctx.getImageData(0, 0, width, height);
          const data = imageData.data;

          // Detecta se é print em modo escuro (média de luminância baixa)
          let lumSum = 0;
          const totalPixels = data.length / 4;
          for (let i = 0; i < data.length; i += 4) {
            lumSum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          }
          const avgLum = lumSum / Math.max(totalPixels, 1);
          const isDarkMode = avgLum < 125;

          const contrast = 1.35;
          for (let i = 0; i < data.length; i += 4) {
            let lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
            if (isDarkMode) lum = 255 - lum;
            lum = (lum - 128) * contrast + 128;
            if (lum < 0) lum = 0;
            if (lum > 255) lum = 255;
            data[i] = lum;
            data[i + 1] = lum;
            data[i + 2] = lum;
          }

          ctx.putImageData(imageData, 0, 0);
        } catch (_) {
          // Se falhar manipulação de pixels, segue com o canvas original
        }

        resolve(canvas);
      };
      img.onerror = () => reject(new Error("Não foi possível carregar a imagem para leitura."));
      img.src = dataUrl;
    });
  }

  async function runOcrOnSource(source, onProgress) {
    if (onProgress) onProgress("Carregando leitor de imagem...");
    await loadScript(TESSERACT_CDN);

    if (!root.Tesseract || typeof root.Tesseract.recognize !== "function") {
      throw new Error("Leitor de imagem indisponível.");
    }

    const result = await root.Tesseract.recognize(source, "por", {
      logger: (info) => {
        if (!onProgress || !info) return;
        if (info.status === "loading tesseract core" || info.status === "loading language traineddata") {
          const pct = Math.round((info.progress || 0) * 100);
          onProgress(`Preparando leitor (${pct}%)...`);
        } else if (info.status === "recognizing text") {
          const pct = Math.round((info.progress || 0) * 100);
          onProgress(`Lendo comprovante (${pct}%)...`);
        }
      }
    });

    return (result && result.data && result.data.text) || "";
  }

  async function extractTextFromPdf(dataUrl, onProgress) {
    if (onProgress) onProgress("Lendo PDF do comprovante...");
    await loadScript(PDFJS_CDN);

    if (!root.pdfjsLib) {
      throw new Error("Leitor de PDF indisponível.");
    }

    root.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_CDN;

    const bytes = dataUrlToUint8Array(dataUrl);
    const pdf = await root.pdfjsLib.getDocument({ data: bytes }).promise;
    const maxPages = Math.min(pdf.numPages, 2);
    let combinedText = "";

    for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      let lastY = null;
      let pageText = "";

      for (const item of content.items || []) {
        const str = item.str || "";
        const y = item.transform ? Math.round(item.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
          pageText += "\n";
        } else if (pageText && !pageText.endsWith("\n") && !pageText.endsWith(" ")) {
          pageText += " ";
        }
        pageText += str;
        if (item.hasEOL) pageText += "\n";
        lastY = y;
      }

      combinedText += `${pageText}\n`;
    }

    // Se o PDF tiver texto selecionável com números, usa direto (instantâneo)
    if (combinedText.trim().length >= 15 && /\d/.test(combinedText)) {
      return combinedText;
    }

    // Fallback: PDF escaneado como imagem -> renderiza página 1 e roda OCR
    if (onProgress) onProgress("PDF escaneado detectado, lendo imagem...");
    const firstPage = await pdf.getPage(1);
    const viewport = firstPage.getViewport({ scale: 2.0 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext("2d");
    await firstPage.render({ canvasContext: ctx, viewport }).promise;

    return runOcrOnSource(canvas, onProgress);
  }

  async function readReceipt(receipt, options = {}) {
    const { goalTargetAmount = 0, onProgress } = options;

    if (!receipt || !receipt.dataUrl) {
      return { amount: null, candidates: [], date: null, method: null, rawText: "" };
    }

    let rawText = "";
    if (receipt.type === "application/pdf") {
      rawText = await extractTextFromPdf(receipt.dataUrl, onProgress);
    } else {
      if (onProgress) onProgress("Preparando imagem do comprovante...");
      const canvas = await prepareImageCanvas(receipt.dataUrl);
      rawText = await runOcrOnSource(canvas, onProgress);
    }

    return parseReceiptText(rawText, goalTargetAmount);
  }

  const api = {
    readReceipt,
    parseReceiptText
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.ReceiptReader = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
