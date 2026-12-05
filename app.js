(function () {
  "use strict";

  const DB_NAME = "ps5_slim_controle_db";
  const DB_VERSION = 1;
  const FALLBACK_STORAGE_KEY = "ps5_slim_controle_fallback_v1";

  const DEFAULT_GOAL = {
    id: "goal",
    title: "PS5 Slim",
    store: "",
    targetAmount: 3500,
    monthlyTarget: 0,
    updatedAt: 0
  };

  let state = {
    goal: { ...DEFAULT_GOAL },
    payments: [],
    deletedIds: {}
  };

  // Anexo atualmente selecionado no formulário
  let pendingReceipt = null;
  let activeBlobUrl = null;
  let toastTimer = null;
  let deferredInstallPrompt = null;
  let ocrRunCounter = 0;
  let syncInProgress = false;
  let syncPending = false;

  // --- Referências DOM ---
  const els = {
    goalTitleDisplay: document.getElementById("goalTitleDisplay"),
    goalStoreDisplay: document.getElementById("goalStoreDisplay"),
    goalTotalDisplay: document.getElementById("goalTotalDisplay"),
    percentDisplay: document.getElementById("percentDisplay"),
    progressTrack: document.getElementById("progressTrack"),
    progressFill: document.getElementById("progressFill"),
    statusBadge: document.getElementById("statusBadge"),
    totalPaidDisplay: document.getElementById("totalPaidDisplay"),
    remainingLabel: document.getElementById("remainingLabel"),
    remainingDisplay: document.getElementById("remainingDisplay"),
    paymentCountDisplay: document.getElementById("paymentCountDisplay"),
    estimateDisplay: document.getElementById("estimateDisplay"),
    goalCompleteBanner: document.getElementById("goalCompleteBanner"),
    completeItemName: document.getElementById("completeItemName"),

    paymentForm: document.getElementById("paymentForm"),
    formHeading: document.getElementById("formHeading"),
    editingPaymentId: document.getElementById("editingPaymentId"),
    btnCancelEdit: document.getElementById("btnCancelEdit"),
    paymentAmount: document.getElementById("paymentAmount"),
    amountPercentPreview: document.getElementById("amountPercentPreview"),
    paymentDate: document.getElementById("paymentDate"),
    paymentMethod: document.getElementById("paymentMethod"),
    paymentNote: document.getElementById("paymentNote"),
    btnSubmitPayment: document.getElementById("btnSubmitPayment"),

    receiptDropzone: document.getElementById("receiptDropzone"),
    receiptInput: document.getElementById("receiptInput"),
    dropzonePlaceholder: document.getElementById("dropzonePlaceholder"),
    dropzonePreview: document.getElementById("dropzonePreview"),
    previewThumb: document.getElementById("previewThumb"),
    previewFileName: document.getElementById("previewFileName"),
    previewFileSize: document.getElementById("previewFileSize"),
    btnRemoveReceipt: document.getElementById("btnRemoveReceipt"),
    ocrStatus: document.getElementById("ocrStatus"),
    ocrSpinner: document.getElementById("ocrSpinner"),
    ocrMessage: document.getElementById("ocrMessage"),
    btnRetryOcr: document.getElementById("btnRetryOcr"),
    ocrCandidates: document.getElementById("ocrCandidates"),

    paymentsList: document.getElementById("paymentsList"),
    historySummary: document.getElementById("historySummary"),
    sortOrder: document.getElementById("sortOrder"),

    btnEditGoal: document.getElementById("btnEditGoal"),
    goalModal: document.getElementById("goalModal"),
    goalForm: document.getElementById("goalForm"),
    goalTitleInput: document.getElementById("goalTitleInput"),
    goalStoreInput: document.getElementById("goalStoreInput"),
    goalTargetInput: document.getElementById("goalTargetInput"),
    goalMonthlyInput: document.getElementById("goalMonthlyInput"),

    receiptModal: document.getElementById("receiptModal"),
    receiptModalTitle: document.getElementById("receiptModalTitle"),
    receiptModalSubtitle: document.getElementById("receiptModalSubtitle"),
    receiptViewerBody: document.getElementById("receiptViewerBody"),
    btnOpenReceiptTab: document.getElementById("btnOpenReceiptTab"),
    btnDownloadReceipt: document.getElementById("btnDownloadReceipt"),

    btnExportBackup: document.getElementById("btnExportBackup"),
    btnImportBackup: document.getElementById("btnImportBackup"),
    importFileInput: document.getElementById("importFileInput"),
    btnPrint: document.getElementById("btnPrint"),
    btnInstallApp: document.getElementById("btnInstallApp"),
    btnDriveSync: document.getElementById("btnDriveSync"),
    driveStatusDot: document.getElementById("driveStatusDot"),
    driveBtnLabel: document.getElementById("driveBtnLabel"),
    footerSyncInfo: document.getElementById("footerSyncInfo"),
    driveModal: document.getElementById("driveModal"),
    driveModalStatus: document.getElementById("driveModalStatus"),
    driveConnectedBox: document.getElementById("driveConnectedBox"),
    driveLastSyncText: document.getElementById("driveLastSyncText"),
    btnSyncNow: document.getElementById("btnSyncNow"),
    btnDisconnectDrive: document.getElementById("btnDisconnectDrive"),
    driveQrCard: document.getElementById("driveQrCard"),
    driveQrContainer: document.getElementById("driveQrContainer"),
    btnCopyMagicLink: document.getElementById("btnCopyMagicLink"),
    driveForm: document.getElementById("driveForm"),
    driveUrlInput: document.getElementById("driveUrlInput"),
    driveTokenInput: document.getElementById("driveTokenInput"),
    btnConnectDrive: document.getElementById("btnConnectDrive"),
    driveGuideDetails: document.getElementById("driveGuideDetails"),
    btnCopyDriveScript: document.getElementById("btnCopyDriveScript"),
    toast: document.getElementById("toast")
  };

  // --- Utilitários de Formatação ---
  const brlFormatter = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL"
  });

  const pctFormatter = new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1
  });

  function formatBRL(value) {
    return brlFormatter.format(Number(value) || 0);
  }

  function formatInputCurrency(value) {
    if (!value && value !== 0) return "";
    return Number(value).toFixed(2).replace(".", ",");
  }

  function parseBRL(raw) {
    if (typeof raw === "number") return Number.isFinite(raw) ? raw : NaN;
    if (!raw) return NaN;
    let cleaned = String(raw).replace(/R\$/gi, "").replace(/\s+/g, "").trim();
    if (!cleaned) return NaN;

    const hasComma = cleaned.includes(",");
    const hasDot = cleaned.includes(".");

    if (hasComma && hasDot) {
      // Ex: 1.250,50
      cleaned = cleaned.replace(/\./g, "").replace(",", ".");
    } else if (hasComma) {
      // Ex: 350,50
      cleaned = cleaned.replace(",", ".");
    } else if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
      // Ex: 3.500
      cleaned = cleaned.replace(/\./g, "");
    }

    const num = Number(cleaned);
    return Number.isFinite(num) ? Math.round(num * 100) / 100 : NaN;
  }

  function formatDateBR(isoDate) {
    if (!isoDate) return "";
    const parts = String(isoDate).split("-");
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  function getTodayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function formatFileSize(bytes) {
    if (!bytes) return "";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function generateId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return `pag_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function showToast(message, type = "info") {
    els.toast.textContent = message;
    els.toast.className = "toast";
    if (type === "error") els.toast.classList.add("toast-error");
    if (type === "success") els.toast.classList.add("toast-success");
    els.toast.classList.remove("hidden");

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.add("hidden");
    }, 3400);
  }

  // --- Persistência (IndexedDB com fallback para localStorage) ---
  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("IndexedDB indisponível"));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains("settings")) {
          db.createObjectStore("settings", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("payments")) {
          db.createObjectStore("payments", { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Erro ao abrir banco de dados"));
    });
    return dbPromise;
  }

  async function loadAllData() {
    try {
      const db = await openDB();
      const tx = db.transaction(["settings", "payments"], "readonly");
      const goalReq = tx.objectStore("settings").get("goal");
      const metaReq = tx.objectStore("settings").get("sync_meta");
      const paymentsReq = tx.objectStore("payments").getAll();

      const [goal, meta, payments] = await Promise.all([
        new Promise((res, rej) => {
          goalReq.onsuccess = () => res(goalReq.result);
          goalReq.onerror = () => rej(goalReq.error);
        }),
        new Promise((res, rej) => {
          metaReq.onsuccess = () => res(metaReq.result);
          metaReq.onerror = () => rej(metaReq.error);
        }),
        new Promise((res, rej) => {
          paymentsReq.onsuccess = () => res(paymentsReq.result || []);
          paymentsReq.onerror = () => rej(paymentsReq.error);
        })
      ]);

      state.goal = goal ? { ...DEFAULT_GOAL, ...goal } : { ...DEFAULT_GOAL };
      state.deletedIds = meta && meta.deletedIds ? { ...meta.deletedIds } : {};
      state.payments = Array.isArray(payments) ? payments : [];
    } catch (err) {
      console.warn("Usando localStorage como fallback:", err);
      try {
        const saved = JSON.parse(localStorage.getItem(FALLBACK_STORAGE_KEY) || "null");
        if (saved) {
          state.goal = { ...DEFAULT_GOAL, ...(saved.goal || {}) };
          state.deletedIds = saved.deletedIds || {};
          state.payments = Array.isArray(saved.payments) ? saved.payments : [];
        }
      } catch (_) {
        // mantém padrão
      }
    }
  }

  function saveFallback() {
    try {
      localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      showToast("Espaço cheio no navegador. Faça um Backup para segurança.", "error");
    }
  }

  async function saveGoalToDB(goal) {
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction("settings", "readwrite");
        tx.objectStore("settings").put({ ...goal, id: "goal" });
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } catch (_) {
      saveFallback();
    }
  }

  async function savePaymentToDB(payment) {
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction("payments", "readwrite");
        tx.objectStore("payments").put(payment);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } catch (_) {
      saveFallback();
    }
  }

  async function deletePaymentFromDB(id) {
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction("payments", "readwrite");
        tx.objectStore("payments").delete(id);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } catch (_) {
      saveFallback();
    }
  }

  async function saveSyncMetaToDB(deletedIds) {
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction("settings", "readwrite");
        tx.objectStore("settings").put({ id: "sync_meta", deletedIds: deletedIds || {} });
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } catch (_) {
      saveFallback();
    }
  }

  async function replaceAllDataInDB(newGoal, newPayments, newDeletedIds) {
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(["settings", "payments"], "readwrite");
        const settingsStore = tx.objectStore("settings");
        settingsStore.put({ ...DEFAULT_GOAL, ...newGoal, id: "goal" });
        settingsStore.put({ id: "sync_meta", deletedIds: newDeletedIds || {} });
        const payStore = tx.objectStore("payments");
        payStore.clear();
        for (const p of newPayments) {
          payStore.put(p);
        }
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } catch (_) {
      saveFallback();
    }
  }

  // --- Processamento de Comprovantes ---
  function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Não foi possível ler o arquivo."));
      reader.readAsDataURL(file);
    });
  }

  function compressImage(file) {
    return new Promise((resolve) => {
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);

      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        const MAX_DIM = 1600;
        let { width, height } = img;

        if (width > MAX_DIM || height > MAX_DIM) {
          if (width >= height) {
            height = Math.round((height * MAX_DIM) / width);
            width = MAX_DIM;
          } else {
            width = Math.round((width * MAX_DIM) / height);
            height = MAX_DIM;
          }
        }

        try {
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);

          const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
          const approxBytes = Math.round((dataUrl.length * 3) / 4);
          resolve({
            name: file.name,
            type: "image/jpeg",
            size: approxBytes,
            dataUrl
          });
        } catch (_) {
          // Fallback sem compressão
          readFileAsDataURL(file).then((dataUrl) => {
            resolve({
              name: file.name,
              type: file.type,
              size: file.size,
              dataUrl
            });
          });
        }
      };

      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        readFileAsDataURL(file).then((dataUrl) => {
          resolve({
            name: file.name,
            type: file.type,
            size: file.size,
            dataUrl
          });
        });
      };

      img.src = objectUrl;
    });
  }

  async function handleReceiptFile(file) {
    if (!file) return;
    const isImage = file.type.startsWith("image/");
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");

    if (!isImage && !isPdf) {
      showToast("Envie uma imagem (JPG, PNG, WEBP) ou um arquivo PDF.", "error");
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      showToast("Arquivo muito grande (limite de 15 MB).", "error");
      return;
    }

    try {
      if (isImage) {
        pendingReceipt = await compressImage(file);
      } else {
        const dataUrl = await readFileAsDataURL(file);
        pendingReceipt = {
          name: file.name,
          type: "application/pdf",
          size: file.size,
          dataUrl
        };
      }
      renderReceiptPreview();
      analyzePendingReceipt();
    } catch (err) {
      showToast("Erro ao processar o comprovante.", "error");
    }
  }

  function hideOcrStatus() {
    ocrRunCounter++;
    els.ocrStatus.className = "ocr-status hidden";
    els.ocrSpinner.classList.add("hidden");
    els.btnRetryOcr.classList.add("hidden");
    els.ocrCandidates.classList.add("hidden");
    els.ocrCandidates.innerHTML = "";
    els.ocrMessage.textContent = "";
  }

  function applyDetectedAmount(amount) {
    els.paymentAmount.value = formatInputCurrency(amount);
    els.paymentAmount.classList.remove("input-autofilled");
    void els.paymentAmount.offsetWidth;
    els.paymentAmount.classList.add("input-autofilled");
    updateAmountPreview();

    els.ocrCandidates.querySelectorAll(".ocr-chip").forEach((chip) => {
      chip.classList.toggle("active", Number(chip.dataset.amount) === amount);
    });
  }

  async function analyzePendingReceipt() {
    if (!pendingReceipt || !window.ReceiptReader) return;

    const currentRun = ++ocrRunCounter;
    els.ocrStatus.className = "ocr-status";
    els.ocrSpinner.classList.remove("hidden");
    els.btnRetryOcr.classList.add("hidden");
    els.ocrCandidates.classList.add("hidden");
    els.ocrCandidates.innerHTML = "";
    els.ocrMessage.textContent = "Lendo valor do comprovante...";

    try {
      const result = await window.ReceiptReader.readReceipt(pendingReceipt, {
        goalTargetAmount: Number(state.goal.targetAmount) || 0,
        onProgress: (msg) => {
          if (currentRun !== ocrRunCounter) return;
          els.ocrMessage.textContent = msg;
        }
      });

      if (currentRun !== ocrRunCounter) return;

      els.ocrSpinner.classList.add("hidden");
      els.btnRetryOcr.classList.remove("hidden");

      if (result.amount) {
        applyDetectedAmount(result.amount);

        const extras = [];
        if (result.date) {
          els.paymentDate.value = result.date;
          extras.push(`data ${formatDateBR(result.date)}`);
        }
        if (result.method) {
          els.paymentMethod.value = result.method;
          extras.push(result.method);
        }

        const extraSuffix = extras.length > 0 ? ` (${extras.join(" • ")})` : "";
        els.ocrStatus.className = "ocr-status ocr-success";
        els.ocrMessage.textContent = `Valor lido: ${formatBRL(result.amount)}${extraSuffix}. Confira se está certinho!`;

        if (result.candidates && result.candidates.length > 1) {
          els.ocrCandidates.innerHTML = "";
          const label = document.createElement("span");
          label.className = "ocr-candidates-label";
          label.textContent = "Outros valores no comprovante:";
          els.ocrCandidates.appendChild(label);

          for (const candidate of result.candidates) {
            const chip = document.createElement("button");
            chip.type = "button";
            chip.className = `ocr-chip${candidate === result.amount ? " active" : ""}`;
            chip.dataset.amount = String(candidate);
            chip.textContent = formatBRL(candidate);
            chip.addEventListener("click", () => applyDetectedAmount(candidate));
            els.ocrCandidates.appendChild(chip);
          }
          els.ocrCandidates.classList.remove("hidden");
        }
      } else {
        els.ocrStatus.className = "ocr-status ocr-warn";
        els.ocrMessage.textContent =
          "Não consegui identificar o valor automaticamente neste comprovante. Digite o valor manualmente abaixo.";
      }
    } catch (err) {
      if (currentRun !== ocrRunCounter) return;
      console.warn("Erro na leitura automática:", err);
      els.ocrSpinner.classList.add("hidden");
      els.btnRetryOcr.classList.remove("hidden");
      els.ocrStatus.className = "ocr-status ocr-warn";
      els.ocrMessage.textContent =
        "Não foi possível ler automaticamente (verifique a internet). Você pode digitar o valor manualmente.";
    }
  }

  function renderReceiptPreview() {
    if (!pendingReceipt) {
      els.dropzonePlaceholder.classList.remove("hidden");
      els.dropzonePreview.classList.add("hidden");
      els.previewThumb.innerHTML = "";
      return;
    }

    els.dropzonePlaceholder.classList.add("hidden");
    els.dropzonePreview.classList.remove("hidden");
    els.previewFileName.textContent = pendingReceipt.name || "Comprovante";
    els.previewFileSize.textContent = formatFileSize(pendingReceipt.size);

    els.previewThumb.innerHTML = "";
    if (pendingReceipt.type === "application/pdf") {
      const chip = document.createElement("span");
      chip.className = "pdf-chip";
      chip.textContent = "PDF";
      els.previewThumb.appendChild(chip);
    } else {
      const img = document.createElement("img");
      img.src = pendingReceipt.dataUrl;
      img.alt = "Prévia do comprovante";
      els.previewThumb.appendChild(img);
    }
  }

  // --- Renderização Principal ---
  function renderDashboard() {
    const goal = state.goal;
    const target = Number(goal.targetAmount) > 0 ? Number(goal.targetAmount) : 1;
    const totalPaid = state.payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const remaining = Math.max(0, target - totalPaid);
    const rawPercent = (totalPaid / target) * 100;
    const clampedPercent = Math.min(100, Math.max(0, rawPercent));
    const isComplete = totalPaid >= target;

    els.goalTitleDisplay.textContent = goal.title || "PS5 Slim";
    document.title = `${goal.title || "PS5 Slim"} — ${pctFormatter.format(clampedPercent)}% pago`;

    els.goalStoreDisplay.textContent = goal.store
      ? `Loja: ${goal.store} • Controle mensal de pagamentos`
      : "Controle mensal de pagamentos e comprovantes";

    els.goalTotalDisplay.textContent = formatBRL(target);
    els.percentDisplay.textContent = `${pctFormatter.format(clampedPercent)}%`;

    els.progressFill.style.width = `${clampedPercent}%`;
    els.progressTrack.setAttribute("aria-valuenow", clampedPercent.toFixed(1));

    // Marcos 0%, 25%, 50%, 75%, 100%
    document.querySelectorAll(".progress-milestones span").forEach((span) => {
      const mark = Number(span.dataset.mark);
      span.classList.toggle("reached", clampedPercent >= mark);
    });

    els.totalPaidDisplay.textContent = formatBRL(totalPaid);

    if (isComplete) {
      const extra = totalPaid - target;
      els.statusBadge.textContent = "Quitado! 100%";
      els.statusBadge.classList.add("badge-done");
      els.remainingLabel.textContent = extra > 0.009 ? "Pago a mais" : "Quanto falta";
      els.remainingDisplay.textContent = extra > 0.009 ? formatBRL(extra) : formatBRL(0);
      els.goalCompleteBanner.classList.remove("hidden");
      els.completeItemName.textContent = goal.title || "PS5 Slim";
    } else {
      els.statusBadge.textContent = totalPaid > 0 ? "Em andamento" : "Pronto para começar";
      els.statusBadge.classList.remove("badge-done");
      els.remainingLabel.textContent = "Quanto falta";
      els.remainingDisplay.textContent = formatBRL(remaining);
      els.goalCompleteBanner.classList.add("hidden");
    }

    const count = state.payments.length;
    els.paymentCountDisplay.textContent = String(count);

    if (isComplete) {
      els.estimateDisplay.textContent = "Tudo pago!";
    } else if (goal.monthlyTarget > 0) {
      const months = Math.ceil(remaining / goal.monthlyTarget);
      els.estimateDisplay.textContent = `~${months} ${months === 1 ? "mês" : "meses"} (a ${formatBRL(goal.monthlyTarget)}/mês)`;
    } else if (count > 0) {
      const avg = totalPaid / count;
      const months = Math.ceil(remaining / avg);
      els.estimateDisplay.textContent = `~${months} ${months === 1 ? "pagamento" : "pagamentos"} na média atual`;
    } else {
      els.estimateDisplay.textContent = "Adicione seu 1º pagamento";
    }

    updateAmountPreview();
  }

  function updateAmountPreview() {
    const val = parseBRL(els.paymentAmount.value);
    const target = Number(state.goal.targetAmount) > 0 ? Number(state.goal.targetAmount) : 0;

    if (!Number.isFinite(val) || val <= 0 || target <= 0) {
      els.amountPercentPreview.textContent = "Digite o valor pago para ver quanto ele soma na meta.";
      els.amountPercentPreview.classList.remove("highlight");
      return;
    }

    const pct = (val / target) * 100;
    els.amountPercentPreview.textContent = `Este pagamento representa +${pctFormatter.format(pct)}% da meta.`;
    els.amountPercentPreview.classList.add("highlight");
  }

  function renderPaymentsList() {
    const target = Number(state.goal.targetAmount) > 0 ? Number(state.goal.targetAmount) : 1;
    const sortBy = els.sortOrder.value;
    const sorted = [...state.payments].sort((a, b) => {
      if (sortBy === "oldest") {
        return (a.date || "").localeCompare(b.date || "") || (a.createdAt || 0) - (b.createdAt || 0);
      }
      if (sortBy === "highest") {
        return (Number(b.amount) || 0) - (Number(a.amount) || 0);
      }
      // newest
      return (b.date || "").localeCompare(a.date || "") || (b.createdAt || 0) - (a.createdAt || 0);
    });

    const withReceipts = state.payments.filter(
      (p) => Boolean(p.receipt && (p.receipt.dataUrl || p.receipt.driveFileId))
    ).length;
    if (sorted.length === 0) {
      els.historySummary.textContent = "Nenhum pagamento registrado ainda";
      els.paymentsList.innerHTML = `
        <div class="empty-state">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
            <rect x="3" y="4" width="18" height="16" rx="3"/>
            <line x1="7" y1="9" x2="17" y2="9"/>
            <line x1="7" y1="13" x2="13" y2="13"/>
          </svg>
          <h3>Ainda não há pagamentos</h3>
          <p>Registre seu primeiro pagamento ao lado e anexe o comprovante para acompanhar a porcentagem subir.</p>
        </div>
      `;
      return;
    }

    els.historySummary.textContent = `${sorted.length} ${sorted.length === 1 ? "pagamento" : "pagamentos"} • ${withReceipts} ${withReceipts === 1 ? "comprovante anexado" : "comprovantes anexados"}`;
    els.paymentsList.innerHTML = "";

    for (const payment of sorted) {
      const pct = ((Number(payment.amount) || 0) / target) * 100;

      const item = document.createElement("article");
      item.className = "payment-item";

      // Miniatura do comprovante
      const hasReceipt = Boolean(payment.receipt && (payment.receipt.dataUrl || payment.receipt.driveFileId));
      if (hasReceipt) {
        const thumbBtn = document.createElement("button");
        thumbBtn.type = "button";
        thumbBtn.className = "payment-thumb-btn";
        thumbBtn.title = "Clique para abrir o comprovante";
        thumbBtn.addEventListener("click", () => openReceiptModal(payment));

        if (payment.receipt.type === "application/pdf") {
          const chip = document.createElement("span");
          chip.className = "pdf-chip";
          chip.textContent = "PDF";
          thumbBtn.appendChild(chip);
        } else if (payment.receipt.dataUrl) {
          const img = document.createElement("img");
          img.src = payment.receipt.dataUrl;
          img.alt = "Comprovante";
          thumbBtn.appendChild(img);
        } else {
          const cloudChip = document.createElement("span");
          cloudChip.className = "cloud-chip";
          cloudChip.textContent = "No\nDrive";
          thumbBtn.appendChild(cloudChip);
        }
        item.appendChild(thumbBtn);
      } else {
        const emptyThumb = document.createElement("div");
        emptyThumb.className = "payment-thumb-empty";
        emptyThumb.textContent = "Sem anexo";
        item.appendChild(emptyThumb);
      }

      // Informações principais
      const main = document.createElement("div");
      main.className = "payment-main";

      const topLine = document.createElement("div");
      topLine.className = "payment-top-line";

      const amountEl = document.createElement("strong");
      amountEl.className = "payment-amount";
      amountEl.textContent = formatBRL(payment.amount);

      const pctEl = document.createElement("span");
      pctEl.className = "payment-pct";
      pctEl.textContent = `+${pctFormatter.format(pct)}%`;

      topLine.append(amountEl, pctEl);
      main.appendChild(topLine);

      if (payment.note) {
        const noteEl = document.createElement("p");
        noteEl.className = "payment-note";
        noteEl.textContent = payment.note;
        main.appendChild(noteEl);
      }

      const meta = document.createElement("div");
      meta.className = "payment-meta";

      const dateSpan = document.createElement("span");
      dateSpan.textContent = formatDateBR(payment.date);
      meta.appendChild(dateSpan);

      if (payment.method) {
        const methodPill = document.createElement("span");
        methodPill.className = "meta-pill";
        methodPill.textContent = payment.method;
        meta.appendChild(methodPill);
      }

      if (payment.receipt && payment.receipt.name) {
        const receiptLabel = document.createElement("span");
        receiptLabel.textContent = `📎 ${payment.receipt.name}`;
        meta.appendChild(receiptLabel);
      }

      main.appendChild(meta);
      item.appendChild(main);

      // Ações
      const actions = document.createElement("div");
      actions.className = "payment-actions no-print";

      if (hasReceipt) {
        const btnView = document.createElement("button");
        btnView.type = "button";
        btnView.className = "btn-mini btn-mini-blue";
        btnView.textContent = "Ver comprovante";
        btnView.addEventListener("click", () => openReceiptModal(payment));
        actions.appendChild(btnView);
      }

      const row = document.createElement("div");
      row.className = "action-row";

      const btnEdit = document.createElement("button");
      btnEdit.type = "button";
      btnEdit.className = "btn-mini";
      btnEdit.textContent = "Editar";
      btnEdit.addEventListener("click", () => startEditPayment(payment));

      const btnDelete = document.createElement("button");
      btnDelete.type = "button";
      btnDelete.className = "btn-mini btn-mini-danger";
      btnDelete.textContent = "Excluir";
      btnDelete.addEventListener("click", () => handleDeletePayment(payment));

      row.append(btnEdit, btnDelete);
      actions.appendChild(row);
      item.appendChild(actions);

      els.paymentsList.appendChild(item);
    }
  }

  function renderAll() {
    renderDashboard();
    renderPaymentsList();
  }

  // --- Formulário de Pagamentos ---
  function resetPaymentForm() {
    els.editingPaymentId.value = "";
    els.paymentForm.reset();
    els.paymentDate.value = getTodayISO();
    pendingReceipt = null;
    els.receiptInput.value = "";
    renderReceiptPreview();
    hideOcrStatus();
    els.formHeading.textContent = "Registrar pagamento";
    els.btnSubmitPayment.textContent = "Salvar pagamento";
    els.btnCancelEdit.classList.add("hidden");
    updateAmountPreview();
  }

  function startEditPayment(payment) {
    els.editingPaymentId.value = payment.id;
    els.paymentAmount.value = formatInputCurrency(payment.amount);
    els.paymentDate.value = payment.date || getTodayISO();
    els.paymentMethod.value = payment.method || "Pix";
    els.paymentNote.value = payment.note || "";
    pendingReceipt = payment.receipt ? { ...payment.receipt } : null;
    els.receiptInput.value = "";
    renderReceiptPreview();
    hideOcrStatus();

    els.formHeading.textContent = "Editar pagamento";
    els.btnSubmitPayment.textContent = "Atualizar pagamento";
    els.btnCancelEdit.classList.remove("hidden");
    updateAmountPreview();

    els.paymentForm.scrollIntoView({ behavior: "smooth", block: "nearest" });
    els.paymentAmount.focus();
  }

  async function handlePaymentSubmit(event) {
    event.preventDefault();

    const amount = parseBRL(els.paymentAmount.value);
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast("Informe um valor pago válido maior que zero.", "error");
      els.paymentAmount.focus();
      return;
    }

    const date = els.paymentDate.value || getTodayISO();
    const method = els.paymentMethod.value || "Pix";
    const note = els.paymentNote.value.trim();
    const editingId = els.editingPaymentId.value;

    const existing = editingId ? state.payments.find((p) => p.id === editingId) : null;
    const oldDriveFileId =
      existing && existing.receipt && existing.receipt.driveFileId ? existing.receipt.driveFileId : null;
    const newDriveFileId =
      pendingReceipt && pendingReceipt.driveFileId ? pendingReceipt.driveFileId : null;

    const now = Date.now();
    const payment = {
      id: existing ? existing.id : generateId(),
      amount,
      date,
      method,
      note,
      receipt: pendingReceipt ? { ...pendingReceipt } : null,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now
    };

    if (existing) {
      state.payments = state.payments.map((p) => (p.id === payment.id ? payment : p));
    } else {
      state.payments.push(payment);
    }

    await savePaymentToDB(payment);
    resetPaymentForm();
    renderAll();
    showToast(existing ? "Pagamento atualizado!" : "Pagamento registrado com sucesso!", "success");

    // Se o comprovante antigo foi removido/trocado, exclui do Drive em segundo plano
    if (oldDriveFileId && oldDriveFileId !== newDriveFileId) {
      deleteDriveReceiptInBackground(oldDriveFileId);
    }
    triggerBackgroundDriveSync();
  }

  async function handleDeletePayment(payment) {
    const ok = window.confirm(
      `Deseja excluir o pagamento de ${formatBRL(payment.amount)} (${formatDateBR(payment.date)})?`
    );
    if (!ok) return;

    const oldDriveFileId = payment.receipt && payment.receipt.driveFileId ? payment.receipt.driveFileId : null;

    state.payments = state.payments.filter((p) => p.id !== payment.id);
    state.deletedIds[payment.id] = Date.now();
    await deletePaymentFromDB(payment.id);
    await saveSyncMetaToDB(state.deletedIds);

    if (els.editingPaymentId.value === payment.id) {
      resetPaymentForm();
    }

    renderAll();
    showToast("Pagamento excluído.");

    if (oldDriveFileId) {
      deleteDriveReceiptInBackground(oldDriveFileId);
    }
    triggerBackgroundDriveSync();
  }

  // --- Modal de Meta ---
  function openGoalModal() {
    els.goalTitleInput.value = state.goal.title || "PS5 Slim";
    els.goalStoreInput.value = state.goal.store || "";
    els.goalTargetInput.value = formatInputCurrency(state.goal.targetAmount);
    els.goalMonthlyInput.value = state.goal.monthlyTarget > 0 ? formatInputCurrency(state.goal.monthlyTarget) : "";
    els.goalModal.classList.remove("hidden");
    els.goalTargetInput.focus();
  }

  async function handleGoalSubmit(event) {
    event.preventDefault();

    const title = els.goalTitleInput.value.trim() || "PS5 Slim";
    const store = els.goalStoreInput.value.trim();
    const targetAmount = parseBRL(els.goalTargetInput.value);
    const monthlyRaw = els.goalMonthlyInput.value.trim();
    const monthlyTarget = monthlyRaw ? parseBRL(monthlyRaw) : 0;

    if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
      showToast("Informe um valor total válido para a meta.", "error");
      els.goalTargetInput.focus();
      return;
    }

    if (monthlyRaw && (!Number.isFinite(monthlyTarget) || monthlyTarget < 0)) {
      showToast("Valor mensal inválido.", "error");
      els.goalMonthlyInput.focus();
      return;
    }

    state.goal = {
      id: "goal",
      title,
      store,
      targetAmount,
      monthlyTarget: monthlyTarget || 0,
      updatedAt: Date.now()
    };

    await saveGoalToDB(state.goal);
    closeModal("goalModal");
    renderAll();
    showToast("Meta atualizada!", "success");
    triggerBackgroundDriveSync();
  }

  // --- Modal de Comprovante ---
  function dataUrlToBlobUrl(dataUrl) {
    const [meta, base64] = dataUrl.split(",");
    const mimeMatch = meta.match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : "application/octet-stream";
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mime });
    return URL.createObjectURL(blob);
  }

  function revokeActiveBlob() {
    if (activeBlobUrl) {
      URL.revokeObjectURL(activeBlobUrl);
      activeBlobUrl = null;
    }
  }

  async function openReceiptModal(payment) {
    if (!payment.receipt || (!payment.receipt.dataUrl && !payment.receipt.driveFileId)) return;
    revokeActiveBlob();

    els.receiptModalTitle.textContent = payment.receipt.name || "Comprovante";
    els.receiptModalSubtitle.textContent = `${formatBRL(payment.amount)} • ${formatDateBR(payment.date)}${payment.note ? ` • ${payment.note}` : ""}`;
    els.receiptModal.classList.remove("hidden");

    // Se o comprovante está só no Google Drive, baixa agora e salva no cache local
    if (!payment.receipt.dataUrl && payment.receipt.driveFileId) {
      els.receiptViewerBody.innerHTML = `<p style="color:#e2e8f0;font-weight:600;">Baixando comprovante do Google Drive...</p>`;
      els.btnOpenReceiptTab.classList.add("hidden");
      try {
        const downloaded = await fetchReceiptFromDrive(payment);
        if (!downloaded) {
          els.receiptViewerBody.innerHTML = `<p style="color:#fca5a5;">Conecte ao Google Drive para baixar este comprovante.</p>`;
          return;
        }
      } catch (err) {
        els.receiptViewerBody.innerHTML = `<p style="color:#fca5a5;">Não foi possível baixar o comprovante do Google Drive.</p>`;
        return;
      }
    }

    const { name, type, dataUrl } = payment.receipt;
    els.receiptViewerBody.innerHTML = "";
    activeBlobUrl = dataUrlToBlobUrl(dataUrl);

    if (type === "application/pdf") {
      const iframe = document.createElement("iframe");
      iframe.src = activeBlobUrl;
      iframe.title = name || "Comprovante em PDF";
      els.receiptViewerBody.appendChild(iframe);
      els.btnOpenReceiptTab.href = activeBlobUrl;
      els.btnOpenReceiptTab.classList.remove("hidden");
    } else {
      const img = document.createElement("img");
      img.src = dataUrl;
      img.alt = name || "Comprovante";
      els.receiptViewerBody.appendChild(img);
      els.btnOpenReceiptTab.href = activeBlobUrl;
      els.btnOpenReceiptTab.classList.remove("hidden");
    }

    els.btnDownloadReceipt.href = activeBlobUrl;
    els.btnDownloadReceipt.download = name || (type === "application/pdf" ? "comprovante.pdf" : "comprovante.jpg");
  }

  function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.add("hidden");
    if (modalId === "receiptModal") {
      els.receiptViewerBody.innerHTML = "";
      revokeActiveBlob();
    }
  }

  // --- Backup e Restauração (.json) ---
  function exportBackup() {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      goal: state.goal,
      payments: state.payments
    };
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");
    a.href = url;
    a.download = `backup-ps5-slim-${getTodayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Backup baixado! Guarde na sua pasta do Google Drive.", "success");
  }

  async function importBackup(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);

      if (!parsed || !parsed.goal || !Array.isArray(parsed.payments)) {
        throw new Error("Arquivo de backup inválido.");
      }

      const ok = window.confirm(
        `Restaurar backup com ${parsed.payments.length} pagamento(s)? Isso substituirá os dados atuais deste navegador.`
      );
      if (!ok) return;

      state.goal = { ...DEFAULT_GOAL, ...parsed.goal, id: "goal", updatedAt: Date.now() };
      state.deletedIds = {};
      state.payments = parsed.payments.map((p) => ({
        ...p,
        id: p.id || generateId(),
        amount: Number(p.amount) || 0,
        updatedAt: p.updatedAt || Date.now()
      }));

      await replaceAllDataInDB(state.goal, state.payments, state.deletedIds);
      resetPaymentForm();
      renderAll();
      showToast("Backup restaurado com sucesso!", "success");
      triggerBackgroundDriveSync();
    } catch (err) {
      showToast("Não foi possível importar este arquivo de backup.", "error");
    } finally {
      els.importFileInput.value = "";
    }
  }

  // --- Eventos ---
  function bindEvents() {
    els.paymentForm.addEventListener("submit", handlePaymentSubmit);
    els.btnCancelEdit.addEventListener("click", resetPaymentForm);
    els.paymentAmount.addEventListener("input", updateAmountPreview);
    els.sortOrder.addEventListener("change", renderPaymentsList);

    // Dropzone de comprovante
    els.receiptDropzone.addEventListener("click", (e) => {
      if (e.target === els.btnRemoveReceipt) return;
      els.receiptInput.click();
    });

    els.receiptDropzone.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        els.receiptInput.click();
      }
    });

    els.receiptInput.addEventListener("change", () => {
      if (els.receiptInput.files && els.receiptInput.files[0]) {
        handleReceiptFile(els.receiptInput.files[0]);
      }
    });

    els.btnRemoveReceipt.addEventListener("click", (e) => {
      e.stopPropagation();
      pendingReceipt = null;
      els.receiptInput.value = "";
      renderReceiptPreview();
      hideOcrStatus();
    });

    els.btnRetryOcr.addEventListener("click", () => {
      analyzePendingReceipt();
    });

    ["dragenter", "dragover"].forEach((evt) => {
      els.receiptDropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        els.receiptDropzone.classList.add("drag-over");
      });
    });

    ["dragleave", "drop"].forEach((evt) => {
      els.receiptDropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        els.receiptDropzone.classList.remove("drag-over");
      });
    });

    els.receiptDropzone.addEventListener("drop", (e) => {
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleReceiptFile(file);
    });

    // Meta
    els.btnEditGoal.addEventListener("click", openGoalModal);
    els.goalForm.addEventListener("submit", handleGoalSubmit);

    // Backup e Impressão
    els.btnExportBackup.addEventListener("click", exportBackup);
    els.btnImportBackup.addEventListener("click", () => els.importFileInput.click());
    els.importFileInput.addEventListener("change", () => {
      if (els.importFileInput.files && els.importFileInput.files[0]) {
        importBackup(els.importFileInput.files[0]);
      }
    });
    els.btnPrint.addEventListener("click", () => window.print());

    // Fechar modais
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });

    [els.goalModal, els.receiptModal, els.driveModal].forEach((modal) => {
      if (!modal) return;
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeModal(modal.id);
      });
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeModal("goalModal");
        closeModal("receiptModal");
        closeModal("driveModal");
      }
    });

    // Google Drive Sync
    if (els.btnDriveSync) {
      els.btnDriveSync.addEventListener("click", openDriveModal);
    }
    if (els.driveForm) {
      els.driveForm.addEventListener("submit", handleDriveConnectSubmit);
    }
    if (els.btnSyncNow) {
      els.btnSyncNow.addEventListener("click", () => syncWithDrive({ silent: false }));
    }
    if (els.btnDisconnectDrive) {
      els.btnDisconnectDrive.addEventListener("click", handleDisconnectDrive);
    }
    if (els.btnCopyDriveScript) {
      els.btnCopyDriveScript.addEventListener("click", handleCopyDriveScript);
    }
    if (els.btnCopyMagicLink) {
      els.btnCopyMagicLink.addEventListener("click", handleCopyMagicLink);
    }
    window.addEventListener("online", () => {
      triggerBackgroundDriveSync();
    });
  }

  // --- Sincronização com Google Drive ---
  function formatTimeShort(ts) {
    if (!ts) return "";
    const d = new Date(ts);
    return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }

  function updateDriveUI(statusOverride) {
    if (!window.DriveSync || !els.driveStatusDot) return;
    const cfg = window.DriveSync.getConfig();

    els.driveStatusDot.className = "drive-dot";
    if (!cfg) {
      els.driveBtnLabel.textContent = "Google Drive";
      els.driveConnectedBox.classList.add("hidden");
      if (els.driveQrCard) els.driveQrCard.classList.add("hidden");
      els.driveForm.classList.remove("hidden");
      els.driveGuideDetails.open = false;
      els.driveModalStatus.textContent =
        "Digite sua senha para puxar seus pagamentos e comprovantes do Google Drive";
      els.footerSyncInfo.innerHTML =
        'Os dados ficam salvos neste navegador e podem ser sincronizados gratuitamente com o seu <strong>Google Drive</strong> (clique em Google Drive no topo).';
      return;
    }

    if (statusOverride === "syncing") {
      els.driveStatusDot.classList.add("syncing");
      els.driveBtnLabel.textContent = "Sincronizando...";
    } else if (statusOverride === "error") {
      els.driveStatusDot.classList.add("error");
      els.driveBtnLabel.textContent = "Drive (offline)";
    } else {
      els.driveStatusDot.classList.add("connected");
      els.driveBtnLabel.textContent = "Drive ativo";
    }

    const syncTime = cfg.lastSyncAt ? ` • Última sinc.: ${formatTimeShort(cfg.lastSyncAt)}` : "";
    els.driveConnectedBox.classList.remove("hidden");
    if (els.driveQrCard) els.driveQrCard.classList.remove("hidden");
    els.driveForm.classList.add("hidden");
    els.driveGuideDetails.open = false;
    els.driveLastSyncText.textContent = `Pasta: ${cfg.folderName || "quanto falta pra compra ps5 slim"}${syncTime}`;
    els.driveModalStatus.textContent = "Sincronização automática ativada na sua conta Google";
    els.footerSyncInfo.innerHTML =
      `Conectado ao seu <strong>Google Drive</strong> (pasta <em>${cfg.folderName || "quanto falta pra compra ps5 slim"}</em>)${syncTime}.`;
  }

  async function renderDriveQrIfConnected() {
    if (!window.DriveSync || !els.driveQrContainer) return;
    const cfg = window.DriveSync.getConfig();
    if (!cfg) {
      els.driveQrContainer.innerHTML = "";
      return;
    }
    const magicUrl = window.DriveSync.buildMagicConnectUrl(cfg);
    els.driveQrContainer.innerHTML = `<span style="font-size:0.8rem;color:#64748b;">Gerando QR Code...</span>`;
    try {
      await window.DriveSync.renderQrCodeSvg(els.driveQrContainer, magicUrl);
    } catch (_) {
      els.driveQrContainer.innerHTML = `<span style="font-size:0.8rem;color:#64748b;">Use o botão abaixo para copiar o link rápido.</span>`;
    }
  }

  function openDriveModal() {
    if (!window.DriveSync) return;
    const cfg = window.DriveSync.getConfig();
    els.driveUrlInput.value = (cfg && cfg.url) || window.DriveSync.DEFAULT_DRIVE_URL || "";
    if (cfg) {
      els.driveTokenInput.value = cfg.token || "";
    }
    updateDriveUI();
    els.driveModal.classList.remove("hidden");
    if (cfg) {
      renderDriveQrIfConnected();
    } else {
      els.driveTokenInput.focus();
    }
  }

  async function copyTextSafe(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMsg, "success");
    } catch (_) {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      showToast(successMsg, "success");
    }
  }

  async function handleCopyDriveScript() {
    if (!window.DriveSync) return;
    await copyTextSafe(
      window.DriveSync.APPS_SCRIPT_TEMPLATE,
      "Código copiado! Cole no script.google.com."
    );
  }

  async function handleCopyMagicLink() {
    if (!window.DriveSync) return;
    const cfg = window.DriveSync.getConfig();
    if (!cfg) return;
    const magicUrl = window.DriveSync.buildMagicConnectUrl(cfg);
    await copyTextSafe(
      magicUrl,
      "Link copiado! Envie para você no WhatsApp e abra no celular."
    );
  }

  async function connectDriveCredentials(url, token, { silentSuccess = false } = {}) {
    const ping = await window.DriveSync.callApi({ url, token }, "ping");
    window.DriveSync.saveConfig({
      url,
      token,
      folderName: ping.folderName || "quanto falta pra compra ps5 slim",
      lastSyncAt: null
    });
    await syncWithDrive({ silent: silentSuccess });
  }

  async function tryAutoConnectFromHash() {
    if (!window.DriveSync || !window.location.hash) return false;
    const creds = window.DriveSync.decodeConnectHash(window.location.hash);
    if (!creds) return false;

    // Remove o hash com a senha da barra de endereço imediatamente
    try {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    } catch (_) {}

    showToast("Conectando ao seu Google Drive...", "info");
    try {
      await connectDriveCredentials(creds.url, creds.token, { silentSuccess: true });
      showToast("Conectado ao Google Drive! Seus dados foram carregados.", "success");
      return true;
    } catch (err) {
      showToast(
        err && err.message ? err.message : "Não foi possível conectar pelo link.",
        "error"
      );
      return false;
    }
  }

  async function handleDriveConnectSubmit(event) {
    event.preventDefault();
    if (!window.DriveSync) return;

    const url = (els.driveUrlInput.value || window.DriveSync.DEFAULT_DRIVE_URL || "").trim();
    const token = els.driveTokenInput.value.trim();

    if (!window.DriveSync.isValidAppsScriptUrl(url)) {
      showToast("URL do Google Apps Script inválida.", "error");
      return;
    }

    if (!token) {
      showToast("Digite a sua senha secreta do Drive.", "error");
      els.driveTokenInput.focus();
      return;
    }

    els.btnConnectDrive.disabled = true;
    els.btnConnectDrive.textContent = "Conectando ao Drive...";

    try {
      await connectDriveCredentials(url, token, { silentSuccess: false });
      closeModal("driveModal");
    } catch (err) {
      showToast(err && err.message ? err.message : "Erro ao conectar ao Google Drive.", "error");
    } finally {
      els.btnConnectDrive.disabled = false;
      els.btnConnectDrive.textContent = "Entrar e puxar meus dados";
    }
  }

  function handleDisconnectDrive() {
    if (!window.DriveSync) return;
    const ok = window.confirm(
      "Desconectar deste navegador? Seus arquivos continuam seguros no Google Drive e neste aparelho."
    );
    if (!ok) return;
    window.DriveSync.clearConfig();
    updateDriveUI();
    showToast("Google Drive desconectado deste navegador.");
  }

  function triggerBackgroundDriveSync() {
    if (!window.DriveSync || !window.DriveSync.getConfig()) return;
    if (!navigator.onLine) {
      updateDriveUI("error");
      return;
    }
    syncWithDrive({ silent: true });
  }

  async function deleteDriveReceiptInBackground(fileId) {
    if (!window.DriveSync || !fileId) return;
    const cfg = window.DriveSync.getConfig();
    if (!cfg || !navigator.onLine) return;
    try {
      await window.DriveSync.callApi(cfg, "deleteReceipt", { fileId });
    } catch (_) {}
  }

  async function fetchReceiptFromDrive(payment) {
    if (!window.DriveSync || !payment || !payment.receipt || !payment.receipt.driveFileId) return false;
    const cfg = window.DriveSync.getConfig();
    if (!cfg) return false;

    const res = await window.DriveSync.callApi(cfg, "getReceipt", {
      fileId: payment.receipt.driveFileId
    });

    if (res && res.receipt && res.receipt.dataUrl) {
      payment.receipt = {
        ...payment.receipt,
        dataUrl: res.receipt.dataUrl,
        type: res.receipt.type || payment.receipt.type,
        size: res.receipt.size || payment.receipt.size
      };
      await savePaymentToDB(payment);
      renderPaymentsList();
      return true;
    }
    return false;
  }

  async function prefetchMissingDriveThumbnails() {
    const missing = state.payments.filter(
      (p) => p.receipt && p.receipt.driveFileId && !p.receipt.dataUrl && p.receipt.type !== "application/pdf"
    );
    for (const payment of missing.slice(0, 6)) {
      try {
        await fetchReceiptFromDrive(payment);
      } catch (_) {
        break;
      }
    }
  }

  async function syncWithDrive({ silent = false } = {}) {
    if (!window.DriveSync) return;
    const cfg = window.DriveSync.getConfig();
    if (!cfg) return;

    if (syncInProgress) {
      syncPending = true;
      return;
    }

    syncInProgress = true;
    updateDriveUI("syncing");

    try {
      // 1. Puxa estado atual do Drive
      const remoteRes = await window.DriveSync.callApi(cfg, "load");

      // 2. Mescla com dados locais sem perder pagamentos recentes
      const merged = window.DriveSync.mergeStates(state, remoteRes.data, DEFAULT_GOAL);
      state.goal = merged.goal;
      state.payments = merged.payments;
      state.deletedIds = merged.deletedIds;

      // 3. Envia comprovantes novos (que têm dataUrl local mas ainda não têm driveFileId)
      for (const payment of state.payments) {
        if (payment.receipt && payment.receipt.dataUrl && !payment.receipt.driveFileId) {
          const uploadRes = await window.DriveSync.callApi(cfg, "uploadReceipt", {
            paymentId: payment.id,
            receipt: payment.receipt
          });
          if (uploadRes && uploadRes.receipt && uploadRes.receipt.driveFileId) {
            payment.receipt.driveFileId = uploadRes.receipt.driveFileId;
          }
        }
      }

      // 4. Salva estado mesclado no IndexedDB local
      await replaceAllDataInDB(state.goal, state.payments, state.deletedIds);

      // 5. Grava JSON leve (sem binários base64) no Drive
      const cloudPayload = {
        version: 1,
        goal: state.goal,
        payments: state.payments.map((p) => window.DriveSync.stripReceiptBinaryForCloud(p)),
        deletedIds: state.deletedIds
      };
      await window.DriveSync.callApi(cfg, "saveData", { data: cloudPayload });

      cfg.lastSyncAt = Date.now();
      window.DriveSync.saveConfig(cfg);
      updateDriveUI("connected");
      renderAll();

      if (!silent) {
        showToast("Sincronizado com o Google Drive!", "success");
      }

      // 6. Baixa miniaturas de comprovantes novos vindos de outro aparelho em segundo plano
      prefetchMissingDriveThumbnails();
    } catch (err) {
      console.warn("Erro na sincronização com Drive:", err);
      updateDriveUI("error");
      if (!silent) {
        showToast(err && err.message ? err.message : "Erro ao sincronizar com o Google Drive.", "error");
      }
    } finally {
      syncInProgress = false;
      if (syncPending) {
        syncPending = false;
        syncWithDrive({ silent: true });
      }
    }
  }

  // --- PWA / Instalação como App no Android ---
  function setupPWA() {
    if ("serviceWorker" in navigator && window.location.protocol !== "file:") {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch((err) => {
          console.warn("Falha ao registrar Service Worker:", err);
        });
      });
    }

    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      if (els.btnInstallApp) {
        els.btnInstallApp.classList.remove("hidden");
      }
    });

    if (els.btnInstallApp) {
      els.btnInstallApp.addEventListener("click", async () => {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice && choice.outcome === "accepted") {
          els.btnInstallApp.classList.add("hidden");
        }
        deferredInstallPrompt = null;
      });
    }

    window.addEventListener("appinstalled", () => {
      deferredInstallPrompt = null;
      if (els.btnInstallApp) {
        els.btnInstallApp.classList.add("hidden");
      }
      showToast("App instalado na tela inicial!", "success");
    });
  }

  // --- Inicialização ---
  async function init() {
    els.paymentDate.value = getTodayISO();
    bindEvents();
    setupPWA();
    await loadAllData();
    renderAll();
    updateDriveUI();
    const connectedByLink = await tryAutoConnectFromHash();
    if (!connectedByLink) {
      triggerBackgroundDriveSync();
    }
  }

  init();
})();
