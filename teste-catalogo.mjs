// Teste do carregamento do catalogo de atividades (cAtivSN).
// Roda com: node teste-catalogo.mjs   (apenas Node, sem dependencias)
import fs from "node:fs";

let falhas = 0;
function ok(nome, cond) {
  console.log((cond ? "ok: " : "FALHOU: ") + nome);
  if (!cond) falhas++;
}

const APP = fs.readFileSync(new URL("./app.js", import.meta.url), "utf8");

// Extrai uma funcao do app.js contando chaves, ignorando chaves dentro de
// strings, templates e comentarios. Independe de onde a funcao termina.
function extrair(nome) {
  const marcas = ["async function " + nome + "(", "function " + nome + "("];
  let ini = -1;
  for (const m of marcas) {
    ini = APP.indexOf(m);
    if (ini >= 0) break;
  }
  if (ini < 0) throw new Error("nao achei a funcao: " + nome);
  let d = 0;
  let abriu = false;
  for (let i = ini; i < APP.length; i++) {
    const c = APP[i];
    if (c === '"' || c === "'" || c === "`") {
      i++;
      while (i < APP.length && APP[i] !== c) {
        if (APP[i] === "\\") i++;
        i++;
      }
      continue;
    }
    if (c === "/" && APP[i + 1] === "/") {
      while (i < APP.length && APP[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && APP[i + 1] === "*") {
      i += 2;
      while (i < APP.length && !(APP[i] === "*" && APP[i + 1] === "/")) i++;
      i++;
      continue;
    }
    if (c === "{") {
      d++;
      abriu = true;
    } else if (c === "}") {
      d--;
      if (abriu && d === 0) return APP.slice(ini, i + 1);
    }
  }
  throw new Error("nao fechou a funcao: " + nome);
}

const CODIGO =
  [extrair("anoDe"), extrair("preencherAtividade"), extrair("carregarAtividades"), extrair("carregarAtividadesCom")].join("\n") +
  "\nreturn carregarAtividades;";

const TODAS = [
  { codigo: "01", descricao: "Revenda", disponivel: true, tpDocsAdmissiveis: ["55", "65"] },
  { codigo: "03", descricao: "Servico", disponivel: true, tpDocsAdmissiveis: ["91"] },
  { codigo: "90", descricao: "Nao tributavel", disponivel: true, tpDocsAdmissiveis: ["55"] },
];

const env = { data: "2027-01-01", doc: "55", gets: 0, urls: [] };
const sel = {
  opcoes: [],
  escolhida: "",
  append: function (o) {
    this.opcoes.push(o);
  },
};
Object.defineProperty(sel, "innerHTML", {
  get: function () {
    return "";
  },
  set: function () {
    this.opcoes = [];
  },
});
Object.defineProperty(sel, "value", {
  get: function () {
    return this.escolhida;
  },
  set: function (v) {
    this.escolhida = v;
  },
});

const state = { atividades: [], catalogo: null };
async function buscar(url) {
  env.gets++;
  env.urls.push(url);
  return { ok: true, status: 200, json: async function () { return TODAS; } };
}
function $(s) {
  if (s === "#data") return { value: env.data };
  if (s === "#tpDoc") return { value: env.doc };
  if (s === "#atividade") return sel;
  if (s === "#atividadeAjuda") return { textContent: "" };
  return null;
}
function atualizarAjudaAtividade() {}
const document = { createElement: function () { return { value: "", textContent: "" }; } };

let carregarAtividades;
try {
  carregarAtividades = new Function(
    "buscar", "$", "state", "document", "atualizarAjudaAtividade", "encodeURIComponent", "Error", "Number", "String", "Math",
    CODIGO
  )(buscar, $, state, document, atualizarAjudaAtividade, encodeURIComponent, Error, Number, String, Math);
} catch (e) {
  console.log("FALHOU: nao consegui extrair as funcoes do app.js -> " + e.message);
  process.exit(1);
}

(async function () {
  try {
    await carregarAtividades();
  } catch (e) {
    console.log("ERRO AO CARREGAR:", e.message);
    process.exit(2);
  }
  ok("primeira carga: 1 GET", env.gets === 1);
  ok("primeira carga: 2 atividades do doc 55", sel.opcoes.length === 2);
  ok("primeira carga: mantem a primeira", sel.escolhida === "01");

  env.data = "2027-06-01";
  await carregarAtividades();
  ok("outra data no mesmo ano: 0 GET", env.gets === 1);
  ok("outra data: select ainda preenchido", sel.opcoes.length === 2);

  env.doc = "91";
  await carregarAtividades();
  ok("troca de documento: 0 GET", env.gets === 1);
  ok("troca de documento: refiltra pelo cache (1 item)", sel.opcoes.length === 1);
  ok("troca de documento: escolhe a do doc 91", sel.escolhida === "03");

  env.data = "2029-01-01";
  await carregarAtividades();
  ok("ano novo: 1 GET", env.gets === 2);
  ok("ano novo: ainda filtra pelo documento", sel.opcoes.length === 1);

  env.data = "2027-01-01";
  await carregarAtividades();
  ok("volta ao ano anterior: 0 GET", env.gets === 2);
  ok(
    "GET so mudou quando o ano mudou",
    env.urls.length === 2 && env.urls[0].includes("2027-01-01") && env.urls[1].includes("2029-01-01")
  );

  console.log(falhas === 0 ? "\nTODOS OS CENARIOS PASSARAM" : "\n" + falhas + " FALHA(S)");
  process.exit(falhas === 0 ? 0 : 1);
})();
