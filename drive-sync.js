(function (root) {
  "use strict";

  const CONFIG_KEY = "ps5_slim_drive_config_v1";

  const APPS_SCRIPT_TEMPLATE = `const SENHA_SECRETA = "TROQUE_POR_UMA_SENHA_FORTE";
const NOME_PASTA = "quanto falta pra compra ps5 slim";
const NOME_SUBPASTA_COMPROVANTES = "comprovantes";
const NOME_ARQUIVO_DADOS = "dados-ps5-slim.json";

function responderJSON(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function obterOuCriarPasta(pai, nome) {
  const iter = pai.getFoldersByName(nome);
  if (iter.hasNext()) return iter.next();
  return pai.createFolder(nome);
}

function obterPastasDoApp() {
  const pastaPrincipal = obterOuCriarPasta(DriveApp.getRootFolder(), NOME_PASTA);
  const pastaComprovantes = obterOuCriarPasta(pastaPrincipal, NOME_SUBPASTA_COMPROVANTES);
  return { pastaPrincipal, pastaComprovantes };
}

function arquivoPertenceAPasta(arquivo, pastaId) {
  const pais = arquivo.getParents();
  while (pais.hasNext()) {
    if (pais.next().getId() === pastaId) return true;
  }
  return false;
}

function lerDadosSalvos(pastaPrincipal) {
  const iter = pastaPrincipal.getFilesByName(NOME_ARQUIVO_DADOS);
  if (!iter.hasNext()) return null;
  const texto = iter.next().getBlob().getDataAsString("UTF-8");
  return JSON.parse(texto);
}

function gravarDados(pastaPrincipal, payload) {
  const json = JSON.stringify(payload, null, 2);
  const iter = pastaPrincipal.getFilesByName(NOME_ARQUIVO_DADOS);
  if (iter.hasNext()) {
    const arquivo = iter.next();
    arquivo.setContent(json);
    return arquivo.getId();
  }
  return pastaPrincipal.createFile(NOME_ARQUIVO_DADOS, json, MimeType.PLAIN_TEXT).getId();
}

function salvarComprovanteNoDrive(pastaComprovantes, paymentId, receipt) {
  const partes = String(receipt.dataUrl || "").split(",");
  if (partes.length < 2) throw new Error("Formato de comprovante inválido.");
  const metaMatch = partes[0].match(/:(.*?);/);
  const mimeType = receipt.type || (metaMatch ? metaMatch[1] : "application/octet-stream");
  const bytes = Utilities.base64Decode(partes[1]);
  const nomeLimpo = String(receipt.name || "comprovante").replace(/[^\\w.\\-() ]+/g, "_").slice(0, 80);
  const nomeFinal = paymentId + "_" + nomeLimpo;

  if (receipt.driveFileId) {
    try {
      const antigo = DriveApp.getFileById(receipt.driveFileId);
      if (arquivoPertenceAPasta(antigo, pastaComprovantes.getId())) antigo.setTrashed(true);
    } catch (_) {}
  }

  const blob = Utilities.newBlob(bytes, mimeType, nomeFinal);
  const criado = pastaComprovantes.createFile(blob);
  return {
    driveFileId: criado.getId(),
    name: receipt.name || nomeLimpo,
    type: mimeType,
    size: bytes.length
  };
}

function lerComprovanteDoDrive(pastaComprovantes, fileId) {
  const arquivo = DriveApp.getFileById(fileId);
  if (!arquivoPertenceAPasta(arquivo, pastaComprovantes.getId())) {
    throw new Error("Arquivo fora da pasta de comprovantes.");
  }
  const blob = arquivo.getBlob();
  const mimeType = blob.getContentType() || "application/octet-stream";
  const base64 = Utilities.base64Encode(blob.getBytes());
  return {
    driveFileId: fileId,
    name: arquivo.getName(),
    type: mimeType,
    size: blob.getBytes().length,
    dataUrl: "data:" + mimeType + ";base64," + base64
  };
}

function excluirComprovanteDoDrive(pastaComprovantes, fileId) {
  if (!fileId) return;
  try {
    const arquivo = DriveApp.getFileById(fileId);
    if (arquivoPertenceAPasta(arquivo, pastaComprovantes.getId())) arquivo.setTrashed(true);
  } catch (_) {}
}

function doGet() {
  return responderJSON({ ok: true, service: "Controle PS5 Slim - Google Drive Sync" });
}

function doPost(e) {
  try {
    if (!SENHA_SECRETA || SENHA_SECRETA === "TROQUE_POR_UMA_SENHA_FORTE") {
      return responderJSON({ ok: false, error: "Defina sua SENHA_SECRETA no topo do script antes de usar." });
    }
    const req = JSON.parse(e && e.postData && e.postData.contents ? e.postData.contents : "{}");
    if (!req || req.token !== SENHA_SECRETA) {
      return responderJSON({ ok: false, error: "Senha secreta incorreta." });
    }
    const { pastaPrincipal, pastaComprovantes } = obterPastasDoApp();

    if (req.action === "ping") {
      return responderJSON({ ok: true, folderName: pastaPrincipal.getName(), serverTime: Date.now() });
    }
    if (req.action === "load") {
      return responderJSON({ ok: true, data: lerDadosSalvos(pastaPrincipal), serverTime: Date.now() });
    }
    if (req.action === "saveData") {
      const data = req.data || {};
      data.updatedAt = Date.now();
      gravarDados(pastaPrincipal, data);
      return responderJSON({ ok: true, updatedAt: data.updatedAt });
    }
    if (req.action === "uploadReceipt") {
      const saved = salvarComprovanteNoDrive(pastaComprovantes, req.paymentId, req.receipt);
      return responderJSON({ ok: true, receipt: saved });
    }
    if (req.action === "getReceipt") {
      return responderJSON({ ok: true, receipt: lerComprovanteDoDrive(pastaComprovantes, req.fileId) });
    }
    if (req.action === "deleteReceipt") {
      excluirComprovanteDoDrive(pastaComprovantes, req.fileId);
      return responderJSON({ ok: true });
    }
    return responderJSON({ ok: false, error: "Ação desconhecida." });
  } catch (err) {
    return responderJSON({ ok: false, error: err && err.message ? err.message : "Erro ao acessar o Google Drive." });
  }
}`;

  function getConfig() {
    try {
      const raw = localStorage.getItem(CONFIG_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.url || !parsed.token) return null;
      return parsed;
    } catch (_) {
      return null;
    }
  }

  function saveConfig(config) {
    localStorage.setItem(
      CONFIG_KEY,
      JSON.stringify({
        url: String(config.url || "").trim(),
        token: String(config.token || "").trim(),
        folderName: config.folderName || "quanto falta pra compra ps5 slim",
        lastSyncAt: config.lastSyncAt || null
      })
    );
  }

  function clearConfig() {
    localStorage.removeItem(CONFIG_KEY);
  }

  function isValidAppsScriptUrl(url) {
    return /^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec(?:\?.*)?$/i.test(String(url || "").trim());
  }

  async function callApi(config, action, payload = {}) {
    if (!config || !config.url || !config.token) {
      throw new Error("Google Drive não configurado.");
    }

    // Usa text/plain para evitar preflight CORS no Google Apps Script
    const response = await fetch(config.url, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify({
        action,
        token: config.token,
        ...payload
      }),
      redirect: "follow"
    });

    if (!response.ok) {
      throw new Error(`Erro de conexão com o Drive (HTTP ${response.status}).`);
    }

    let json;
    try {
      json = await response.json();
    } catch (_) {
      throw new Error("Resposta inválida do Google Apps Script. Verifique se a implantação está como 'Qualquer pessoa'.");
    }

    if (!json || !json.ok) {
      throw new Error((json && json.error) || "Erro desconhecido no Google Drive.");
    }

    return json;
  }

  function stripReceiptBinaryForCloud(payment) {
    if (!payment.receipt) return { ...payment, receipt: null };
    return {
      ...payment,
      receipt: {
        name: payment.receipt.name || "comprovante",
        type: payment.receipt.type || "image/jpeg",
        size: payment.receipt.size || 0,
        driveFileId: payment.receipt.driveFileId || null
      }
    };
  }

  /**
   * Mescla dados locais com dados remotos do Google Drive sem perder alterações recentes.
   */
  function mergeStates(localState, remoteData, defaultGoal) {
    if (!remoteData) {
      return {
        goal: { ...defaultGoal, ...localState.goal },
        payments: [...localState.payments],
        deletedIds: { ...(localState.deletedIds || {}) }
      };
    }

    const mergedDeleted = {
      ...(remoteData.deletedIds || {}),
      ...(localState.deletedIds || {})
    };

    // Goal: mantém o mais recente (ou o remoto se local ainda não foi alterado)
    const localGoalTs = Number(localState.goal && localState.goal.updatedAt) || 0;
    const remoteGoalTs = Number(remoteData.goal && remoteData.goal.updatedAt) || 0;
    const chosenGoal =
      remoteData.goal && remoteGoalTs >= localGoalTs
        ? { ...defaultGoal, ...remoteData.goal, id: "goal" }
        : { ...defaultGoal, ...localState.goal, id: "goal" };

    const byId = new Map();

    // Carrega locais primeiro
    for (const p of localState.payments || []) {
      byId.set(p.id, { ...p });
    }

    // Mescla remotos
    for (const rp of remoteData.payments || []) {
      const deletedAt = mergedDeleted[rp.id] || 0;
      const remoteTs = Number(rp.updatedAt || rp.createdAt) || 0;
      if (deletedAt > remoteTs) continue;

      const existing = byId.get(rp.id);
      if (!existing) {
        byId.set(rp.id, { ...rp });
      } else {
        const localTs = Number(existing.updatedAt || existing.createdAt) || 0;
        if (remoteTs > localTs) {
          // Preserva dataUrl em cache local se o driveFileId for o mesmo
          const mergedReceipt = rp.receipt
            ? {
                ...rp.receipt,
                dataUrl:
                  existing.receipt &&
                  existing.receipt.driveFileId &&
                  existing.receipt.driveFileId === rp.receipt.driveFileId &&
                  existing.receipt.dataUrl
                    ? existing.receipt.dataUrl
                    : null
              }
            : null;
          byId.set(rp.id, { ...rp, receipt: mergedReceipt });
        } else if (existing.receipt && !existing.receipt.driveFileId && rp.receipt && rp.receipt.driveFileId) {
          existing.receipt.driveFileId = rp.receipt.driveFileId;
        }
      }
    }

    // Remove itens marcados como excluídos após sua última atualização
    const payments = [];
    for (const p of byId.values()) {
      const deletedAt = mergedDeleted[p.id] || 0;
      const ts = Number(p.updatedAt || p.createdAt) || 0;
      if (deletedAt > ts) continue;
      payments.push(p);
    }

    return {
      goal: chosenGoal,
      payments,
      deletedIds: mergedDeleted
    };
  }

  const api = {
    APPS_SCRIPT_TEMPLATE,
    getConfig,
    saveConfig,
    clearConfig,
    isValidAppsScriptUrl,
    callApi,
    stripReceiptBinaryForCloud,
    mergeStates
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.DriveSync = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
