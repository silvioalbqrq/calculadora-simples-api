// Calculadora Simples Nacional — IBS/CBS.
// O DAS é estimado localmente pela LC 123; o IBS/CBS da operação vem do motor
// oficial da Receita Federal (API do Simples Nacional, NT 2026.005).
(() => {
  "use strict";

  // Base da API do motor do Simples (Render). PRECISA do sufixo "/api": as rotas
  // são /api/versao e /api/calculadora/... — sem ele, tudo responde 404 e a página
  // nasce "motor offline". Ordem: ?api= da URL > window.API_BASE > padrão.
  const HOST_PADRAO = "https://calculadora-simples-api-1.onrender.com";
  const API = (() => {
    const daUrl = new URLSearchParams(location.search).get("api");
    let base = String(daUrl || window.API_BASE || HOST_PADRAO).trim().replace(/\/+$/, "");
    if (!/\/api$/.test(base)) base += "/api";
    return base;
  })();

  // O plano gratuito do Render hiberna: o primeiro acesso depois de um tempo
  // parado pode levar ~1 min. Esperamos mais que o padrão do navegador.
  const ESPERA_MS = 90000;
  async function buscar(caminho, opcoes) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ESPERA_MS);
    try {
      return await fetch(API + caminho, Object.assign({}, opcoes, { signal: ctl.signal }));
    } finally {
      clearTimeout(t);
    }
  }
  // cbsFixo: percentual de CBS já escolhido (estimado ou digitado). Null = recalcular pelo anexo.
  // cbsFixo / ibsFixo: valores digitados pelo usuário (null = seguir a pastilha)
  // catalogo: última resposta crua de /atividades ({ ano, lista }) para não
  // refazer o GET quando só o documento muda ou a data continua no mesmo ano.
  const state = { atividades: [], versao: null, cbsFixo: null, ibsFixo: null, catalogo: null, calculando: false };

  const $ = (sel) => document.querySelector(sel);
  const nfMoney = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  const nfPct = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 });

  // Alíquotas nominais e deduções da LC 123/2006 (Anexos I a V).
  // cbs = fração média do DAS correspondente a PIS+Cofins em 2027 (vira CBS), estimativa.
  const ANEXOS = {
    I: { cbs: 15.5, faixas: [[180000, 4, 0], [360000, 7.3, 5940], [720000, 9.5, 13860], [1800000, 10.7, 22500], [3600000, 14.3, 87300], [4800000, 19, 378000]] },
    II: { cbs: 15, faixas: [[180000, 4.5, 0], [360000, 7.8, 5940], [720000, 10, 13860], [1800000, 11.2, 22500], [3600000, 14.7, 85500], [4800000, 30, 720000]] },
    III: { cbs: 14.5, faixas: [[180000, 6, 0], [360000, 11.2, 9360], [720000, 13.5, 17640], [1800000, 16, 35640], [3600000, 21, 125640], [4800000, 33, 648000]] },
    IV: { cbs: 16, faixas: [[180000, 4.5, 0], [360000, 9, 8100], [720000, 10.2, 12420], [1800000, 14, 39780], [3600000, 22, 183780], [4800000, 33, 828000]] },
    V: { cbs: 14, faixas: [[180000, 15.5, 0], [360000, 18, 4500], [720000, 19.5, 9900], [1800000, 20.5, 17100], [3600000, 23, 62100], [4800000, 30.5, 540000]] },
  };
  // Repartição dos tributos do DAS — Resolução CGSN nº 196/2026 (Anexos I a V).
  // A partilha muda no período de transição; a chave é o ano da data do fato gerador.
  const REPARTICAO = {
    "2027/2028": {
      I: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "ICMS", "IBS"], faixas: [
        [5.5, 3.5, 15.33, 41.5, 34, 0.17],
        [5.5, 3.5, 15.33, 41.5, 34, 0.17],
        [5.5, 3.5, 15.33, 42, 33.5, 0.17],
        [5.5, 3.5, 15.33, 42, 33.5, 0.17],
        [5.5, 3.5, 15.33, 42, 33.5, 0.17],
        [13.58, 10.06, 34.02, 42.34, null, null]
      ] },
      II: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "IPI", "ICMS", "IBS"], faixas: [
        [5.5, 3.5, 13.85, 37.5, 7.5, 32, 0.15],
        [5.5, 3.5, 13.85, 37.5, 7.5, 32, 0.15],
        [5.5, 3.5, 13.85, 37.5, 7.5, 32, 0.15],
        [5.5, 3.5, 13.85, 37.5, 7.5, 32, 0.15],
        [5.5, 3.5, 13.85, 37.5, 7.5, 32, 0.15],
        [8.53, 7.53, 25.22, 23.59, 35.13, null, null]
      ] },
      III: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "ISS", "IBS"], faixas: [
        [4, 3.5, 15.43, 43.4, 33.5, 0.17],
        [4, 3.5, 16.91, 43.4, 32, 0.19],
        [4, 3.5, 16.41, 43.4, 32.5, 0.19],
        [4, 3.5, 16.41, 43.4, 32.5, 0.19],
        [4, 3.5, 15.43, 43.4, 33.5, 0.17],
        [35.09, 15.04, 19.29, 30.58, null, null]
      ] },
      IV: { tributos: ["IRPJ", "CSLL", "CBS", "ISS", "IBS"], faixas: [
        [18.8, 15.2, 21.26, 44.5, 0.24],
        [19.8, 15.2, 24.73, 40, 0.27],
        [20.8, 15.2, 23.74, 40, 0.26],
        [17.8, 19.2, 22.75, 40, 0.25],
        [18.8, 19.2, 21.76, 40, 0.24],
        [53.71, 21.59, 24.7, null, null]
      ] },
      V: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "ISS", "IBS"], faixas: [
        [25, 15, 16.96, 28.85, 14, 0.19],
        [23, 15, 16.96, 27.85, 17, 0.19],
        [24, 15, 17.95, 23.85, 19, 0.2],
        [21, 15, 18.94, 23.85, 21, 0.21],
        [23, 12.5, 16.96, 23.85, 23.5, 0.19],
        [35.1, 15.54, 19.78, 29.58, null, null]
      ] }
    },
    "2029": {
      I: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "ICMS", "IBS"], faixas: [
        [5.5, 3.5, 15.5, 41.5, 30.6, 3.4],
        [5.5, 3.5, 15.5, 41.5, 30.6, 3.4],
        [5.5, 3.5, 15.5, 42, 30.15, 3.35],
        [5.5, 3.5, 15.5, 42, 30.15, 3.35],
        [5.5, 3.5, 15.5, 42, 30.15, 3.35],
        [13.5, 10, 34.4, 42.1, null, null]
      ] },
      II: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "IPI", "ICMS", "IBS"], faixas: [
        [5.5, 3.5, 14, 37.5, 7.5, 28.8, 3.2],
        [5.5, 3.5, 14, 37.5, 7.5, 28.8, 3.2],
        [5.5, 3.5, 14, 37.5, 7.5, 28.8, 3.2],
        [5.5, 3.5, 14, 37.5, 7.5, 28.8, 3.2],
        [5.5, 3.5, 14, 37.5, 7.5, 28.8, 3.2],
        [8.5, 7.5, 25.5, 23.5, 35, null, null]
      ] },
      III: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "ISS", "IBS"], faixas: [
        [4, 3.5, 15.6, 43.4, 30.15, 3.35],
        [4, 3.5, 17.1, 43.4, 28.8, 3.2],
        [4, 3.5, 16.6, 43.4, 29.25, 3.25],
        [4, 3.5, 16.6, 43.4, 29.25, 3.25],
        [4, 3.5, 15.6, 43.4, 30.15, 3.35],
        [35, 15, 19.5, 30.5, null, null]
      ] },
      IV: { tributos: ["IRPJ", "CSLL", "CBS", "ISS", "IBS"], faixas: [
        [18.8, 15.2, 21.5, 40.05, 4.45],
        [19.8, 15.2, 25, 36, 4],
        [20.8, 15.2, 24, 36, 4],
        [17.8, 19.2, 23, 36, 4],
        [18.8, 19.2, 22, 36, 4],
        [53.5, 21.5, 25, null, null]
      ] },
      V: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "ISS", "IBS"], faixas: [
        [25, 15, 17.15, 28.85, 12.6, 1.4],
        [23, 15, 17.15, 27.85, 15.3, 1.7],
        [24, 15, 18.15, 23.85, 17.1, 1.9],
        [21, 15, 19.15, 23.85, 18.9, 2.1],
        [23, 12.5, 17.15, 23.85, 21.15, 2.35],
        [35, 15.5, 20, 29.5, null, null]
      ] }
    },
    "2030": {
      I: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "ICMS", "IBS"], faixas: [
        [5.5, 3.5, 15.5, 41.5, 27.2, 6.8],
        [5.5, 3.5, 15.5, 41.5, 27.2, 6.8],
        [5.5, 3.5, 15.5, 42, 26.8, 6.7],
        [5.5, 3.5, 15.5, 42, 26.8, 6.7],
        [5.5, 3.5, 15.5, 42, 26.8, 6.7],
        [13.5, 10, 34.4, 42.1, null, null]
      ] },
      II: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "IPI", "ICMS", "IBS"], faixas: [
        [5.5, 3.5, 14, 37.5, 7.5, 25.6, 6.4],
        [5.5, 3.5, 14, 37.5, 7.5, 25.6, 6.4],
        [5.5, 3.5, 14, 37.5, 7.5, 25.6, 6.4],
        [5.5, 3.5, 14, 37.5, 7.5, 25.6, 6.4],
        [5.5, 3.5, 14, 37.5, 7.5, 25.6, 6.4],
        [8.5, 7.5, 25.5, 23.5, 35, null, null]
      ] },
      III: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "ISS", "IBS"], faixas: [
        [4, 3.5, 15.6, 43.4, 26.8, 6.7],
        [4, 3.5, 17.1, 43.4, 25.6, 6.4],
        [4, 3.5, 16.6, 43.4, 26, 6.5],
        [4, 3.5, 16.6, 43.4, 26, 6.5],
        [4, 3.5, 15.6, 43.4, 26.8, 6.7],
        [35, 15, 19.5, 30.5, null, null]
      ] },
      IV: { tributos: ["IRPJ", "CSLL", "CBS", "ISS", "IBS"], faixas: [
        [18.8, 15.2, 21.5, 35.6, 8.9],
        [19.8, 15.2, 25, 32, 8],
        [20.8, 15.2, 24, 32, 8],
        [17.8, 19.2, 23, 32, 8],
        [18.8, 19.2, 22, 32, 8],
        [53.5, 21.5, 25, null, null]
      ] },
      V: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "ISS", "IBS"], faixas: [
        [25, 15, 17.15, 28.85, 11.2, 2.8],
        [23, 15, 17.15, 27.85, 13.6, 3.4],
        [24, 15, 18.15, 23.85, 15.2, 3.8],
        [21, 15, 19.15, 23.85, 16.8, 4.2],
        [23, 12.5, 17.15, 23.85, 18.8, 4.7],
        [35, 15.5, 20, 29.5, null, null]
      ] }
    },
    "2031": {
      I: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "ICMS", "IBS"], faixas: [
        [5.5, 3.5, 15.5, 41.5, 23.8, 10.2],
        [5.5, 3.5, 15.5, 41.5, 23.8, 10.2],
        [5.5, 3.5, 15.5, 42, 23.45, 10.05],
        [5.5, 3.5, 15.5, 42, 23.45, 10.05],
        [5.5, 3.5, 15.5, 42, 23.45, 10.05],
        [13.5, 10, 34.4, 42.1, null, null]
      ] },
      II: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "IPI", "ICMS", "IBS"], faixas: [
        [5.5, 3.5, 14, 37.5, 7.5, 22.4, 9.6],
        [5.5, 3.5, 14, 37.5, 7.5, 22.4, 9.6],
        [5.5, 3.5, 14, 37.5, 7.5, 22.4, 9.6],
        [5.5, 3.5, 14, 37.5, 7.5, 22.4, 9.6],
        [5.5, 3.5, 14, 37.5, 7.5, 22.4, 9.6],
        [8.5, 7.5, 25.5, 23.5, 35, null, null]
      ] },
      III: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "ISS", "IBS"], faixas: [
        [4, 3.5, 15.6, 43.4, 23.45, 10.05],
        [4, 3.5, 17.1, 43.4, 22.4, 9.6],
        [4, 3.5, 16.6, 43.4, 22.75, 9.75],
        [4, 3.5, 16.6, 43.4, 22.75, 9.75],
        [4, 3.5, 15.6, 43.4, 23.45, 10.05],
        [35, 15, 19.5, 30.5, null, null]
      ] },
      IV: { tributos: ["IRPJ", "CSLL", "CBS", "ISS", "IBS"], faixas: [
        [18.8, 15.2, 21.5, 31.15, 13.35],
        [19.8, 15.2, 25, 28, 12],
        [20.8, 15.2, 24, 28, 12],
        [17.8, 19.2, 23, 28, 12],
        [18.8, 19.2, 22, 28, 12],
        [53.5, 21.5, 25, null, null]
      ] },
      V: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "ISS", "IBS"], faixas: [
        [25, 15, 17.15, 28.85, 9.8, 4.2],
        [23, 15, 17.15, 27.85, 11.9, 5.1],
        [24, 15, 18.15, 23.85, 13.3, 5.7],
        [21, 15, 19.15, 23.85, 14.7, 6.3],
        [23, 12.5, 17.15, 23.85, 16.45, 7.05],
        [35, 15.5, 20, 29.5, null, null]
      ] }
    },
    "2032": {
      I: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "ICMS", "IBS"], faixas: [
        [5.5, 3.5, 15.5, 41.5, 20.4, 13.6],
        [5.5, 3.5, 15.5, 41.5, 20.4, 13.6],
        [5.5, 3.5, 15.5, 42, 20.1, 13.4],
        [5.5, 3.5, 15.5, 42, 20.1, 13.4],
        [5.5, 3.5, 15.5, 42, 20.1, 13.4],
        [13.5, 10, 34.4, 42.1, null, null]
      ] },
      II: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "IPI", "ICMS", "IBS"], faixas: [
        [5.5, 3.5, 14, 37.5, 7.5, 19.2, 12.8],
        [5.5, 3.5, 14, 37.5, 7.5, 19.2, 12.8],
        [5.5, 3.5, 14, 37.5, 7.5, 19.2, 12.8],
        [5.5, 3.5, 14, 37.5, 7.5, 19.2, 12.8],
        [5.5, 3.5, 14, 37.5, 7.5, 19.2, 12.8],
        [8.5, 7.5, 25.5, 23.5, 35, null, null]
      ] },
      III: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "ISS", "IBS"], faixas: [
        [4, 3.5, 15.6, 43.4, 20.1, 13.4],
        [4, 3.5, 17.1, 43.4, 19.2, 12.8],
        [4, 3.5, 16.6, 43.4, 19.5, 13],
        [4, 3.5, 16.6, 43.4, 19.5, 13],
        [4, 3.5, 15.6, 43.4, 20.1, 13.4],
        [35, 15, 19.5, 30.5, null, null]
      ] },
      IV: { tributos: ["IRPJ", "CSLL", "CBS", "ISS", "IBS"], faixas: [
        [18.8, 15.2, 21.5, 26.7, 17.8],
        [19.8, 15.2, 25, 24, 16],
        [20.8, 15.2, 24, 24, 16],
        [17.8, 19.2, 23, 24, 16],
        [18.8, 19.2, 22, 24, 16],
        [53.5, 21.5, 25, null, null]
      ] },
      V: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "ISS", "IBS"], faixas: [
        [25, 15, 17.15, 28.85, 8.4, 5.6],
        [23, 15, 17.15, 27.85, 10.2, 6.8],
        [24, 15, 18.15, 23.85, 11.4, 7.6],
        [21, 15, 19.15, 23.85, 12.6, 8.4],
        [23, 12.5, 17.15, 23.85, 14.1, 9.4],
        [35, 15.5, 20, 29.5, null, null]
      ] }
    },
    "2033+": {
      I: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "IBS"], faixas: [
        [5.5, 3.5, 15.5, 41.5, 34],
        [5.5, 3.5, 15.5, 41.5, 34],
        [5.5, 3.5, 15.5, 42, 33.5],
        [5.5, 3.5, 15.5, 42, 33.5],
        [5.5, 3.5, 15.5, 42, 33.5],
        [13.5, 10, 34.4, 42.1, null]
      ] },
      II: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "IPI", "IBS"], faixas: [
        [5.5, 3.5, 14, 37.5, 7.5, 32],
        [5.5, 3.5, 14, 37.5, 7.5, 32],
        [5.5, 3.5, 14, 37.5, 7.5, 32],
        [5.5, 3.5, 14, 37.5, 7.5, 32],
        [5.5, 3.5, 14, 37.5, 7.5, 32],
        [8.5, 7.5, 25.5, 23.5, 35, null]
      ] },
      III: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "IBS"], faixas: [
        [4, 3.5, 15.6, 43.4, 33.5],
        [4, 3.5, 17.1, 43.4, 32],
        [4, 3.5, 16.6, 43.4, 32.5],
        [4, 3.5, 16.6, 43.4, 32.5],
        [4, 3.5, 15.6, 43.4, 33.5],
        [35, 15, 19.5, 30.5, null]
      ] },
      IV: { tributos: ["IRPJ", "CSLL", "CBS", "IBS"], faixas: [
        [18.8, 15.2, 21.5, 44.5],
        [19.8, 15.2, 25, 40],
        [20.8, 15.2, 24, 40],
        [17.8, 19.2, 23, 40],
        [18.8, 19.2, 22, 40],
        [53.5, 21.5, 25, null]
      ] },
      V: { tributos: ["IRPJ", "CSLL", "CBS", "CPP", "IBS"], faixas: [
        [25, 15, 17.15, 28.85, 14],
        [23, 15, 17.15, 27.85, 17],
        [24, 15, 18.15, 23.85, 19],
        [21, 15, 19.15, 23.85, 21],
        [23, 12.5, 17.15, 23.85, 23.5],
        [35, 15.5, 20, 29.5, null]
      ] }
    }
  };

  const LIMITE = 4800000;
  const SUBLIMITE = 3600000;

  function parseNum(v) {
    const s = String(v == null ? "" : v).trim().replace(/[^\d,.-]/g, "");
    if (!s) return NaN;
    if (!s.includes(",") && /^\d{1,3}(\.\d{3})+$/.test(s)) return Number(s.replace(/\./g, ""));
    return Number(s.replace(/\./g, "").replace(",", "."));
  }
  const money = (n) => (Number.isFinite(n) ? nfMoney.format(n) : "—");
  const pct = (n) => (Number.isFinite(n) ? nfPct.format(n) + "%" : "—");
  const pctInput = (n) => n.toFixed(4).replace(".", ",");
  const valor2 = (n) => (Number.isFinite(n) ? n.toFixed(2) : "0.00");
  const valor4 = (n) => (Number.isFinite(n) ? n.toFixed(4) : "0.0000");

  function hojeISO() {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function atualAtividade() {
    return state.atividades.find((a) => a.codigo === $("#atividade").value) || null;
  }

  function fatorR() {
    const rbt12 = parseNum($("#rbt12").value);
    const folha = parseNum($("#folha").value);
    return rbt12 > 0 && Number.isFinite(folha) ? folha / rbt12 : NaN;
  }

  // ---------- DAS (LC 123) ----------
  function dadosDas() {
    const rbt12 = parseNum($("#rbt12").value);
    const folha = parseNum($("#folha").value);
    const anexo = $("#anexo").value;
    const atividade = atualAtividade();
    if (atividade && atividade.codigo === "90") return { zero: true };
    if (!(rbt12 > 0) || !ANEXOS[anexo]) return null;

    const tabela = ANEXOS[anexo];

    // Fora do Simples ou acima do sublimite: não se estima o DAS. Extrapolar a
    // última faixa produziria uma alíquota inventada (ex.: 11,44% com RBT12 5 mi).
    if (rbt12 > LIMITE) {
      return { fora: true, motivo: "RBT12 acima de R$ 4,8 milhões: a empresa não está no Simples Nacional; não há DAS a estimar." };
    }
    if (rbt12 > SUBLIMITE) {
      return { fora: true, motivo: "RBT12 acima do sublimite de R$ 3,6 milhões: ICMS/ISS saem do DAS, então a alíquota efetiva do anexo não se aplica." };
    }

    let faixaIndice = tabela.faixas.findIndex((f) => rbt12 <= f[0]);
    if (faixaIndice < 0) faixaIndice = tabela.faixas.length - 1;
    const faixa = tabela.faixas[faixaIndice];
    const efetiva = ((rbt12 * faixa[1] / 100 - faixa[2]) / rbt12) * 100;
    const avisos = [];

    const fr = Number.isFinite(folha) ? folha / rbt12 : NaN;
    if (atividade && atividade.sujeitaFatorR && Number.isFinite(fr)) {
      const sugerido = fr >= 0.28 ? "III" : "V";
      if (sugerido !== anexo) avisos.push(`Fator R de ${pct(fr * 100)} indica Anexo ${sugerido}; ajuste o anexo para o DAS correto.`);
    }
    return { rbt12, folha, anexo, efetiva, cbsRate: efetiva * tabela.cbs / 100, avisos, fr, faixaIndice };
  }

  function somaBases() {
    return [...document.querySelectorAll("#itens .base")].reduce((s, i) => {
      const n = parseNum(i.value);
      return s + (Number.isFinite(n) ? n : 0);
    }, 0);
  }

  function anoDaData() {
    const ano = Number(String($("#data").value || "").slice(0, 4));
    return Number.isFinite(ano) && ano > 0 ? ano : 2027;
  }

  function tabelaReparticao(ano) {
    if (ano <= 2028) return { periodo: "2027/2028", dados: REPARTICAO["2027/2028"] };
    if (ano >= 2033) return { periodo: "2033 em diante", dados: REPARTICAO["2033+"] };
    return { periodo: String(ano), dados: REPARTICAO[String(ano)] || REPARTICAO["2027/2028"] };
  }

  function faixaTexto(anexo, indice) {
    const faixas = ANEXOS[anexo].faixas;
    const max = faixas[indice][0];
    if (indice === 0) return "até " + money(max);
    return "de " + money(faixas[indice - 1][0] + 0.01) + " a " + money(max);
  }

  // Percentual efetivo de um tributo na pastilha, truncado (não arredondado)
  // em 4 casas: 0,6132% aparece inteiro e 0,00999% não vira 0,0100%.
  // Truncar mantém a soma dos tributos ≤ alíquota efetiva (nunca > 100%).
  function quatroCasas(n) {
    const t = Math.trunc(n * 10000 + 1e-9) / 10000;
    return t.toFixed(4).replace(".", ",");
  }

  function pctDe(pcts, tab, tributo) {
    const v = pcts[tab.tributos.indexOf(tributo)];
    return Number.isFinite(v) ? v : 0;
  }

  function ibsShare(ano, anexo, faixaIndice) {
    const { dados } = tabelaReparticao(ano);
    return reparticaoDe(dados, anexo, faixaIndice, "IBS");
  }

  function cbsShare(ano, anexo, faixaIndice) {
    const { dados } = tabelaReparticao(ano);
    return reparticaoDe(dados, anexo, faixaIndice, "CBS");
  }

  // Fração (0 a 1) do tributo na faixa; 0 quando o anexo/faixa não o têm.
  function reparticaoDe(dados, anexo, faixaIndice, tributo) {
    const tab = dados[anexo];
    const pcts = tab && tab.faixas[faixaIndice];
    return pcts ? pctDe(pcts, tab, tributo) / 100 : 0;
  }

  function paragrafoAjuda(texto) {
    const p = document.createElement("p");
    p.className = "ajuda";
    p.textContent = texto;
    return p;
  }

  function renderReparticao(d, base) {
    const corpo = $("#reparticaoCorpo");
    if (!corpo) return;
    corpo.replaceChildren();
    if (!d) {
      corpo.append(paragrafoAjuda("Informe o RBT12 para ver a repartição dos tributos."));
      return;
    }
    if (d.zero) {
      corpo.append(paragrafoAjuda("Atividade 90: operação não tributável; não há repartição do DAS."));
      return;
    }
    if (d.fora) {
      corpo.append(paragrafoAjuda(d.motivo));
      return;
    }

    const { periodo, dados } = tabelaReparticao(anoDaData());
    const tab = dados[d.anexo];
    if (!tab) return;
    const pcts = tab.faixas[d.faixaIndice];
    const das = base * d.efetiva / 100;

    // Liga esta seção às alíquotas efetivas de IBS e CBS (PGDAS-D): o campo IBS
    // seguia fixo em 0,1% e o CBS era arredondado em 4 casas, então pastilha e
    // card podiam divergir. Quando o usuário não editou IBS/CBS manualmente,
    // os dois campos passam a receber os mesmos percentuais da pastilha desta
    // faixa (4 casas, truncados). Ver renderDas(): se ainda estiverem ligados
    // à estimativa, eles são recalculados para refletir a edição.
    $("#pCBS").value = quatroCasas(d.efetiva * cbsShare(anoDaData(), d.anexo, d.faixaIndice));
    $("#pIBS").value = quatroCasas(d.efetiva * ibsShare(anoDaData(), d.anexo, d.faixaIndice));

    const titulo = document.createElement("p");
    titulo.className = "ajuda reparticao-faixa";
    titulo.textContent = `Anexo ${d.anexo} — ${d.faixaIndice + 1}ª faixa (RBT12 ${faixaTexto(d.anexo, d.faixaIndice)})`;
    corpo.append(titulo);

    const tabela = document.createElement("table");
    tabela.className = "tabela";
    const thead = document.createElement("thead");
    const trh = document.createElement("tr");
    for (const [texto, classe] of [
      ["Tributo", ""],
      ["Pastilha do Tributo", "centro"],
      ["Partilha (%)", "num"],
      ["Valor (R$)", "num"],
    ]) {
      const th = document.createElement("th");
      th.textContent = texto;
      if (classe) th.className = classe;
      trh.append(th);
    }
    thead.append(trh);
    const tbody = document.createElement("tbody");
    tab.tributos.forEach((nome, i) => {
      const tr = document.createElement("tr");
      const tdNome = document.createElement("td");
      tdNome.textContent = nome;
      // Pastilha: alíquota efetiva do tributo sobre a receita da operação.
      const tdPastilha = document.createElement("td");
      tdPastilha.className = "centro";
      if (pcts[i] == null) {
        tdPastilha.textContent = "—";
      } else {
        const pastilha = document.createElement("span");
        pastilha.className = "pastilha";
        pastilha.textContent = quatroCasas(pcts[i] * d.efetiva / 100) + "%";
        tdPastilha.append(pastilha);
      }
      const tdPct = document.createElement("td");
      tdPct.className = "num";
      tdPct.textContent = pcts[i] == null ? "—" : pct(pcts[i]);
      const tdValor = document.createElement("td");
      tdValor.className = "num";
      tdValor.textContent = pcts[i] == null ? "—" : money(das * pcts[i] / 100);
      tr.append(tdNome, tdPastilha, tdPct, tdValor);
      tbody.append(tr);
    });
    tabela.append(thead, tbody);
    corpo.append(tabela);

    const notas = [
      "A pastilha é a alíquota efetiva do tributo sobre a receita da operação " +
      "(repartição × alíquota efetiva do DAS).",
      "Fonte: Resolução CGSN nº 196/2026, Anexo " + d.anexo + ", vigência " + periodo +
      ". Valores calculados sobre o DAS estimado desta operação.",
      "As alíquotas efetivas de IBS e CBS (PGDAS-D) saem das pastilhas desses tributos, " +
      "também em 4 casas." +
      (state.ibsFixo != null || state.cbsFixo != null ? " Um dos campos foi editado à mão e não acompanha mais." : ""),
    ];
    if (d.anexo === "IV") notas.push("No Anexo IV, a CPP é recolhida fora do DAS.");
    if ((d.anexo === "III" || d.anexo === "IV") && d.faixaIndice === 4) {
      notas.push("O ISS efetivo é limitado a 5%; o excedente é redistribuído aos demais tributos e ao IBS.");
    }
    corpo.append(paragrafoAjuda(notas.join(" ")));
  }

  function renderDas() {
    const d = dadosDas();
    const base = somaBases();
    renderReparticao(d, base);
    if (!d) {
      $("#aliqDas").textContent = "—";
      $("#dasValor").textContent = "—";
      $("#parcelaCbs").textContent = "—";
      $("#dasFonte").textContent = "Informe o RBT12 para estimar o DAS.";
      return;
    }
    if (d.zero) {
      $("#aliqDas").textContent = "Não tributável";
      $("#dasValor").textContent = money(0);
      $("#parcelaCbs").textContent = money(0);
      $("#dasFonte").textContent = "Atividade 90: operação não tributável; sem DAS sobre esta receita.";
      return;
    }
    if (d.fora) {
      $("#aliqDas").textContent = "Não se aplica";
      $("#dasValor").textContent = "—";
      $("#parcelaCbs").textContent = "—";
      $("#dasFonte").textContent = d.motivo;
      return;
    }

    if (!state.ibsFixo) $("#pIBS").value = quatroCasas(d.efetiva * ibsShare(anoDaData(), d.anexo, d.faixaIndice));
    if (!state.cbsFixo) $("#pCBS").value = quatroCasas(d.efetiva * cbsShare(anoDaData(), d.anexo, d.faixaIndice));
    else if ($("#pCBS").value === "") $("#pCBS").value = pctInput(d.cbsRate);
    const cbs = parseNum($("#pCBS").value);
    $("#aliqDas").textContent = pct(d.efetiva);
    $("#dasValor").textContent = money(base * d.efetiva / 100);
    $("#parcelaCbs").textContent = money(base * (Number.isFinite(cbs) ? cbs : 0) / 100);

    const partes = [];
    if (d.avisos.length) partes.push(d.avisos.join(" "));
    const atual = atualAtividade();
    if (Number.isFinite(d.fr) && atual && atual.sujeitaFatorR) partes.push(`Fator R: ${pct(d.fr * 100)}.`);
    partes.push(`Estimativa: ${pct(ANEXOS[d.anexo].cbs)} do DAS vira CBS; IBS-teste de 0,1%. Confira no PGDAS-D.`);
    $("#dasFonte").textContent = partes.join(" ");
  }

  // ---------- Itens ----------
  function renumerar() {
    [...document.querySelectorAll("#itens .item")].forEach((row, i) => {
      row.querySelector(".item-num").textContent = String(i + 1);
      row.querySelectorAll("input").forEach((inp) => inp.setAttribute("aria-label", inp.dataset.rotulo + " do item " + (i + 1)));
    });
  }

  function ehServico() {
    return $("#tpDoc").value === "91";
  }

  function atualizarCamposDoc() {
    const serv = ehServico();
    document.querySelectorAll("#itens .item").forEach(function (row) {
      row.querySelector(".rot-ncm").hidden = serv;
      row.querySelector(".rot-nbs").hidden = !serv;
    });
  }

  function criarItem(dados = {}) {
    const row = document.createElement("div");
    row.className = "item";
    row.innerHTML =
      '<span class="item-num" aria-hidden="true"></span>' +
      '<label>Base (R$)<input class="base" data-rotulo="Base de cálculo" inputmode="decimal" autocomplete="off" placeholder="1.000,00"></label>' +
      '<label class="rot-ncm">NCM<input class="ncm" data-rotulo="NCM" inputmode="numeric" autocomplete="off" maxlength="8" placeholder="22030000"></label>' +
      '<label class="rot-nbs">NBS<input class="nbs" data-rotulo="NBS" inputmode="numeric" autocomplete="off" maxlength="9" placeholder="NBS"></label>' +
      '<label class="rot-cct">cClassTrib<input class="cct" data-rotulo="cClassTrib" inputmode="numeric" autocomplete="off" maxlength="6" value="000001"></label>' +
      '<button type="button" class="remover" title="Remover item" aria-label="Remover item">×</button>';
    row.querySelector(".base").value = dados.base || "";
    row.querySelector(".ncm").value = dados.ncm || "";
    row.querySelector(".nbs").value = dados.nbs || "";
    row.querySelector(".cct").value = dados.cct || "000001";
    row.querySelector(".remover").addEventListener("click", () => {
      if (document.querySelectorAll("#itens .item").length === 1) return;
      row.remove();
      renumerar();
      renderDas();
    });
    row.querySelector(".base").addEventListener("input", renderDas);
    $("#itens").append(row);
    atualizarCamposDoc();
    renumerar();
  }

  function lerItens() {
    return [...document.querySelectorAll("#itens .item")].map((row, i) => ({
      numero: i + 1,
      base: parseNum(row.querySelector(".base").value),
      ncm: row.querySelector(".ncm").value.replace(/\D/g, ""),
      nbs: row.querySelector(".nbs").value.replace(/\D/g, ""),
      cct: row.querySelector(".cct").value.replace(/\D/g, ""),
    }));
  }

  // ---------- Catálogo e versão ----------
  async function carregarVersao() {
    try {
      const r = await buscar("/versao", { headers: { Accept: "application/json" } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const v = await r.json();
      state.versao = v;
      $("#motor").textContent = "motor " + v.versaoApp + " · base " + v.versaoDb;
      $("#motor").className = "motor ok";
      $("#versao").textContent = "Motor oficial " + v.versaoApp + " · base " + v.versaoDb + " · " + (v.descricaoVersaoDb || "");
    } catch (e) {
      $("#motor").textContent = "motor offline";
      $("#motor").className = "motor erro";
      $("#versao").textContent = "Motor indisponível agora. Se o serviço do Render estava parado, ele acorda em até um minuto — recarregue a página.";
    }
  }

  function anoDe(data) {
    const ano = Number(String(data || "").slice(0, 4));
    return Number.isFinite(ano) && ano > 0 ? ano : 0;
  }

  function preencherAtividade(sel, manter) {
    const anterior = manter != null ? manter : sel.value;
    sel.innerHTML = "";
    for (const a of state.atividades) {
      const opt = document.createElement("option");
      opt.value = a.codigo;
      opt.textContent = a.codigo + " — " + a.descricao;
      sel.append(opt);
    }
    // O placeholder existe só no HTML; se nenhum item casou com a data, repõe para não ficar vazio sem aviso.
    if (!state.atividades.length) {
      const vazio = document.createElement("option");
      vazio.value = "";
      vazio.textContent = "Sem atividade para esta data";
      sel.append(vazio);
    }
    const mantida = state.atividades.find((a) => a.codigo === anterior);
    sel.value = mantida ? anterior : (state.atividades[0] ? state.atividades[0].codigo : "");
  }

  async function carregarAtividades() {
    const data = $("#data").value || "2027-01-01";
    const doc = $("#tpDoc").value;
    const sel = $("#atividade");
    try {
      // O catálogo só muda de ano em ano: dentro do mesmo ano reaproveita a
      // resposta e refiltra pelo documento (trocar 55/65/91 não faz GET).
      const ano = anoDe(data);
      const todas = state.catalogo && state.catalogo[ano];
      if (!todas) {
        const r = await buscar("/calculadora/simples-nacional/atividades?data=" + encodeURIComponent(data), {
          headers: { Accept: "application/json" },
        });
        if (!r.ok) throw new Error("HTTP " + r.status);
        return carregarAtividadesCom(ano, await r.json());
      }
      return carregarAtividadesCom(ano, todas);
    } catch (e) {
      sel.innerHTML = '<option value="">Catálogo indisponível</option>';
      $("#atividadeAjuda").textContent = "Não foi possível carregar o catálogo. Confira a conexão com o motor e recarregue.";
    }
  }

  function carregarAtividadesCom(ano, todas) {
    const doc = $("#tpDoc").value;
    const sel = $("#atividade");
    if (!state.catalogo) state.catalogo = {};
    state.catalogo[ano] = todas;
    // O catálogo é por documento; sem filtro (ou documento fora do catálogo) mostra todas.
    state.atividades = todas.filter((a) => a.disponivel && (a.tpDocsAdmissiveis || []).map(String).includes(String(doc)));
    if (!state.atividades.length) state.atividades = todas.filter((a) => a.disponivel);
    preencherAtividade(sel);
    atualizarAjudaAtividade();
  }

  function sugerirAnexo() {
    const a = atualAtividade();
    if (!a) return;
    let sugerido = null;
    if (a.sujeitaFatorR) sugerido = fatorR() >= 0.28 ? 'III' : 'V';
    else if (a.anexoSemFatorR) {
      const m = a.anexoSemFatorR.match(/(III|II|IV|I|V)/);
      if (m) sugerido = m[1];
    }
    if (sugerido && ANEXOS[sugerido]) $('#anexo').value = sugerido;
  }

  // So mexe no anexo quando a atividade e sujeita ao Fator R.
  function sugerirAnexoPeloFatorR() {
    const a = atualAtividade();
    if (a && a.sujeitaFatorR) $('#anexo').value = fatorR() >= 0.28 ? 'III' : 'V';
  }

  function atualizarAjudaAtividade() {
    const a = atualAtividade();
    if (!a) {
      $("#atividadeAjuda").textContent = "Selecione a atividade da nota.";
      return;
    }
    const anexo = a.sujeitaFatorR ? "Anexo III ou V (Fator R)" : "Anexo " + (a.anexoSemFatorR || "-");
    $("#atividadeAjuda").textContent = anexo + " - documentos " + (a.tpDocsAdmissiveis || []).join(", ") + ".";
  }
  // ---------- Resultado ----------
  function falha(titulo, mensagem, itens) {
    const box = $("#resultado");
    box.innerHTML = "";
    const h2 = document.createElement("h2");
    h2.textContent = titulo;
    box.append(h2);
    if (mensagem) {
      const p = document.createElement("p");
      p.className = "dica";
      p.textContent = mensagem;
      box.append(p);
    }
    if (itens && itens.length) {
      const ul = document.createElement("ul");
      ul.className = "erros";
      for (const it of itens) {
        const li = document.createElement("li");
        const strong = document.createElement("strong");
        strong.textContent = it.titulo || "Erro";
        li.append(strong);
        if (it.detalhe) li.append(document.createTextNode(" " + it.detalhe));
        ul.append(li);
      }
      box.append(ul);
    }
  }

  function tile(rotulo, valor, classe) {
    const div = document.createElement("div");
    div.className = "tile" + (classe ? " " + classe : "");
    const s = document.createElement("span");
    s.textContent = rotulo;
    const strong = document.createElement("strong");
    strong.textContent = valor;
    div.append(s, strong);
    return div;
  }
  // ---------- Iniciar ----------
  function iniciar() {
    const hoje = hojeISO();
    const data = $("#data");
    data.min = "2027-01-01";
    data.value = hoje >= "2027-01-01" ? hoje : "2027-01-01";
    $("#apiHost").textContent = API.startsWith("http") ? API : location.origin + API;

    criarItem();
    limparResultado();
    carregarVersao();
    carregarAtividades().then(function () {
      sugerirAnexo();
      renderDas();
    });

    $("#rbt12").addEventListener("input", function () {
      sugerirAnexoPeloFatorR();
      renderDas();
    });
    $("#folha").addEventListener("input", function () {
      sugerirAnexoPeloFatorR();
      renderDas();
    });
    $("#anexo").addEventListener("change", function () {
      state.cbsFixo = null;
      state.ibsFixo = null;
      renderDas();
    });
    $("#atividade").addEventListener("change", function () {
      sugerirAnexo();
      atualizarAjudaAtividade();
      renderDas();
    });
    $("#tpDoc").addEventListener("change", function () {
      atualizarCamposDoc();
      carregarAtividades().then(function () {
        sugerirAnexo();
        renderDas();
      });
    });
    $("#data").addEventListener("change", function () {
      carregarAtividades().then(function () {
        sugerirAnexo();
        renderDas();
      });
    });
    // IBS e CBS seguem a pastilha da faixa enquanto o usuário não os editar.
    $("#pCBS").addEventListener("input", function () {
      state.cbsFixo = $("#pCBS").value;
      renderDas();
    });
    $("#pIBS").addEventListener("input", function () {
      state.ibsFixo = $("#pIBS").value;
      renderDas();
    });
    $("#reestimar").addEventListener("click", function () {
      state.cbsFixo = null;
      state.ibsFixo = null;
      renderDas();
    });
    $("#addItem").addEventListener("click", function () {
      const bases = document.querySelectorAll("#itens .base");
      const ultimo = bases[bases.length - 1];
      criarItem({ base: ultimo ? ultimo.value : "" });
      renderDas();
    });
    $("#form").addEventListener("submit", calcular);
  }

  function limparResultado() {
    const box = $("#resultado");

    box.innerHTML = "";
    const vazio = document.createElement("div");
    vazio.className = "vazio";
    const h2 = document.createElement("h2");
    h2.textContent = "Resultado";
    const p = document.createElement("p");
    p.textContent = "Preencha os dados e clique em Calcular pelo motor oficial.";
    vazio.append(h2, p);
    box.append(vazio);
  }

  function renderResultado(j, enviado) {
    const box = $("#resultado");
    box.innerHTML = "";
    const objetos = Array.isArray(j.objetos) ? j.objetos : [];
    if (!objetos.length) {
      falha("Sem itens calculados", "O motor respondeu sem itens. Confira a operação.", []);
      return;
    }

    const ibs = Number(j.total && j.total.vIBSSNtot != null ? j.total.vIBSSNtot : 0);
    const cbs = Number(j.total && j.total.vCBSSNtot != null ? j.total.vCBSSNtot : 0);
    const baseTotal = Number(j.total && j.total.vRBSNtot != null ? j.total.vRBSNtot : enviado.bases.reduce(function (s, b) { return s + b; }, 0));
    const is = Number(j.total && j.total.totalIs != null ? j.total.totalIs : 0);
    const d = dadosDas();
    const dasAplicavel = d && !d.zero && !d.fora && Number.isFinite(d.efetiva);
    const dasOperacao = dasAplicavel ? baseTotal * d.efetiva / 100 : null;

    const h2 = document.createElement("h2");
    h2.textContent = "Resultado";
    box.append(h2);

    const resumo = document.createElement("div");
    resumo.className = "resumo";
    resumo.append(
      tile("Base da operação", money(baseTotal), ""),
      tile("IBS", money(ibs), ""),
      tile("CBS", money(cbs), ""),
      tile("Crédito ao comprador (IBS + CBS)", money(ibs + cbs), "destaque")
    );
    box.append(resumo);

    const compara = document.createElement("p");
    compara.className = "dica";
    let textoDas;
    if (d && d.zero) textoDas = "Atividade 90: operação não tributável, sem DAS sobre esta receita.";
    else if (d && d.fora) textoDas = "DAS não estimado: " + d.motivo;
    else if (dasAplicavel) textoDas = "DAS estimado sobre a mesma base: " + money(dasOperacao) +
      " (alíquota efetiva " + pct(d.efetiva) + ", Anexo " + d.anexo + ").";
    else textoDas = "Informe o RBT12 para estimar o DAS sobre esta base.";
    compara.textContent = textoDas + (is > 0 ? " Imposto Seletivo informado: " + money(is) + "." : "");
    box.append(compara);

    const tabela = document.createElement("table");
    tabela.className = "tabela";
    const thead = document.createElement("thead");
    const trh = document.createElement("tr");
    for (const t of ["Item", "Base", "IBS", "CBS", "Situação"]) {
      const th = document.createElement("th");
      th.textContent = t;
      if (t === "Base" || t === "IBS" || t === "CBS") th.className = "num";
      trh.append(th);
    }
    thead.append(trh);
    const tbody = document.createElement("tbody");
    for (const o of objetos) {
      const tr = document.createElement("tr");
      const tdNum = document.createElement("td");
      tdNum.textContent = String(o.nObj);
      const tdBase = document.createElement("td");
      tdBase.className = "num";
      tdBase.textContent = money(Number(o.tribCalc && o.tribCalc.vRBSNitem ? o.tribCalc.vRBSNitem : (enviado.bases[o.nObj - 1] || 0)));
      const tdIbs = document.createElement("td");
      tdIbs.className = "num";
      tdIbs.textContent = o.tribCalc ? money(Number(o.tribCalc.vIBSSN)) : "-";
      const tdCbs = document.createElement("td");
      tdCbs.className = "num";
      tdCbs.textContent = o.tribCalc ? money(Number(o.tribCalc.vCBSSN)) : "-";
      const tdEstado = document.createElement("td");
      const badge = document.createElement("span");
      const estado = o.estadoItem || "-";
      badge.className = "badge " + (estado === "CALCULADO" ? "ok" : estado === "NAO_CALCULADO" ? "aviso" : "erro");
      badge.textContent = estado === "CALCULADO" ? "Calculado" : estado === "NAO_CALCULADO" ? "Não calculado" : "Inconsistência";
      tdEstado.append(badge);
      tr.append(tdNum, tdBase, tdIbs, tdCbs, tdEstado);
      tbody.append(tr);
    }
    tabela.append(thead, tbody);
    box.append(tabela);
    box.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function calcular(ev) {
    ev.preventDefault();
    if (state.calculando) return;

    const atividade = atualAtividade();
    const itens = lerItens();
    const data = $("#data").value;
    const tpDoc = $("#tpDoc").value;
    const pIBS = parseNum($("#pIBS").value);
    const pCBS = parseNum($("#pCBS").value);
    const problemas = [];

    if (!atividade) problemas.push("Selecione a atividade da nota.");
    if (!data || data < "2027-01-01") problemas.push("A data do fato gerador deve ser 2027-01-01 ou posterior.");
    if (!Number.isFinite(pIBS) || pIBS < 0 || pIBS > 100) problemas.push("Alíquota efetiva do IBS inválida (0 a 100%).");
    if (!Number.isFinite(pCBS) || pCBS < 0 || pCBS > 100) problemas.push("Alíquota efetiva da CBS inválida (0 a 100%).");
    for (const it of itens) {
      if (!(it.base > 0)) problemas.push("Item " + it.numero + ": informe a base de cálculo.");
      if (tpDoc !== "91" && it.ncm.length !== 8) problemas.push("Item " + it.numero + ": o NCM deve ter 8 dígitos.");
      if (tpDoc === "91" && it.nbs && it.nbs.length !== 9) problemas.push("Item " + it.numero + ": o NBS deve ter 9 dígitos (ou ficar em branco).");
      if (it.cct.length !== 6) problemas.push("Item " + it.numero + ": o cClassTrib deve ter 6 dígitos.");
    }
    if (problemas.length) {
      falha("Confira os dados", "", problemas.map(function (p) { return { titulo: "Atenção", detalhe: p }; }));
      $("#resultado").scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    const payload = {
      id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
      versao: "2.0.0",
      data: data,
      tpDoc: tpDoc,
      CRT: "1",
      itens: itens.map(function (it) {
        return {
          numero: it.numero,
          cAtivSN: atividade.codigo,
          cClassTrib: it.cct,
          ncm: tpDoc === "91" ? "" : it.ncm,
          nbs: tpDoc === "91" ? it.nbs : "",
          baseCalculo: valor2(it.base),
          valorImpostoSeletivo: "0.00",
          pIBSSN: valor4(pIBS),
          pCBSSN: valor4(pCBS),
        };
      }),
    };

    state.calculando = true;
    const botao = $("#calcular");
    botao.disabled = true;
    botao.textContent = "Calculando…";
    try {
      const r = await buscar("/calculadora/observabilidade/simples-nacional", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload),
      });
      const j = await r.json().catch(function () { return null; });
      if (!r.ok) {
        const erros = ((j && j.errors) || []).map(function (e) {
          return { titulo: (e.code || "Erro") + " - " + (e.title || ""), detalhe: e.detail || "" };
        });
        falha("O motor recusou o cálculo", (j && j.detail) || ("A API respondeu HTTP " + r.status + "."), erros);
      } else {
        renderResultado(j, { bases: itens.map(function (it) { return it.base; }) });
      }
    } catch (e) {
      falha(
        "Motor indisponível",
        "Não foi possível falar com o motor do Simples. Se o serviço no Render estava hibernando, aguarde um minuto e clique de novo.",
        [{ titulo: e.name === "AbortError" ? "Tempo esgotado (90 s)" : e.message, detalhe: "" }]
      );
    } finally {
      state.calculando = false;
      botao.disabled = false;
      botao.textContent = "Calcular pelo motor oficial";
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();
})();
