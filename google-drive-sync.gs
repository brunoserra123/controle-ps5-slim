/**
 * Sincronização do Controle PS5 Slim com o seu Google Drive (100% gratuito e privado)
 *
 * Como ativar (leva ~2 minutos):
 * 1. Acesse https://script.google.com e clique em "Novo projeto"
 * 2. Apague o código que vier e cole TODO este arquivo
 * 3. Troque "TROQUE_POR_UMA_SENHA_FORTE" abaixo por uma senha pessoal sua
 * 4. Clique em "Implantar" -> "Nova implantação" -> tipo "App da Web"
 *    - Executar como: "Eu"
 *    - Quem pode acessar: "Qualquer pessoa"
 * 5. Clique em "Implantar", autorize o acesso ao seu Google Drive e copie a URL gerada
 * 6. No site Controle PS5 Slim, clique em "Google Drive", cole a URL e a sua senha!
 */

const SENHA_SECRETA = "TROQUE_POR_UMA_SENHA_FORTE";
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
  if (!iter.hasNext()) {
    return null;
  }
  const arquivo = iter.next();
  const texto = arquivo.getBlob().getDataAsString("UTF-8");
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
  const novo = pastaPrincipal.createFile(NOME_ARQUIVO_DADOS, json, MimeType.PLAIN_TEXT);
  return novo.getId();
}

function salvarComprovanteNoDrive(pastaComprovantes, paymentId, receipt) {
  const partes = String(receipt.dataUrl || "").split(",");
  if (partes.length < 2) {
    throw new Error("Formato de comprovante inválido.");
  }

  const metaMatch = partes[0].match(/:(.*?);/);
  const mimeType = receipt.type || (metaMatch ? metaMatch[1] : "application/octet-stream");
  const bytes = Utilities.base64Decode(partes[1]);
  const nomeLimpo = String(receipt.name || "comprovante")
    .replace(/[^\w.\-() ]+/g, "_")
    .slice(0, 80);
  const nomeFinal = paymentId + "_" + nomeLimpo;

  // Se já existe um arquivo anterior com o mesmo ID na pasta, manda para a lixeira antes
  if (receipt.driveFileId) {
    try {
      const antigo = DriveApp.getFileById(receipt.driveFileId);
      if (arquivoPertenceAPasta(antigo, pastaComprovantes.getId())) {
        antigo.setTrashed(true);
      }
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
    if (arquivoPertenceAPasta(arquivo, pastaComprovantes.getId())) {
      arquivo.setTrashed(true);
    }
  } catch (_) {}
}

function doGet() {
  return responderJSON({
    ok: true,
    service: "Controle PS5 Slim - Google Drive Sync",
    message: "Endpoint ativo. Conecte usando a URL e sua senha no site."
  });
}

function doPost(e) {
  try {
    if (!SENHA_SECRETA || SENHA_SECRETA === "TROQUE_POR_UMA_SENHA_FORTE") {
      return responderJSON({
        ok: false,
        error: "Defina sua SENHA_SECRETA no topo do Google Apps Script antes de usar."
      });
    }

    const bodyText = e && e.postData && e.postData.contents ? e.postData.contents : "{}";
    const req = JSON.parse(bodyText);

    if (!req || req.token !== SENHA_SECRETA) {
      return responderJSON({ ok: false, error: "Senha secreta incorreta." });
    }

    const { pastaPrincipal, pastaComprovantes } = obterPastasDoApp();
    const action = req.action;

    if (action === "ping") {
      return responderJSON({
        ok: true,
        folderName: pastaPrincipal.getName(),
        serverTime: Date.now()
      });
    }

    if (action === "load") {
      const data = lerDadosSalvos(pastaPrincipal);
      return responderJSON({
        ok: true,
        data: data,
        serverTime: Date.now()
      });
    }

    if (action === "saveData") {
      const data = req.data || {};
      data.updatedAt = Date.now();
      gravarDados(pastaPrincipal, data);
      return responderJSON({
        ok: true,
        updatedAt: data.updatedAt
      });
    }

    if (action === "uploadReceipt") {
      const saved = salvarComprovanteNoDrive(pastaComprovantes, req.paymentId, req.receipt);
      return responderJSON({
        ok: true,
        receipt: saved
      });
    }

    if (action === "getReceipt") {
      const receipt = lerComprovanteDoDrive(pastaComprovantes, req.fileId);
      return responderJSON({
        ok: true,
        receipt: receipt
      });
    }

    if (action === "deleteReceipt") {
      excluirComprovanteDoDrive(pastaComprovantes, req.fileId);
      return responderJSON({ ok: true });
    }

    return responderJSON({ ok: false, error: "Ação desconhecida." });
  } catch (err) {
    return responderJSON({
      ok: false,
      error: err && err.message ? err.message : "Erro interno ao acessar o Google Drive."
    });
  }
}
