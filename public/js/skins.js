// As três skins. Cada uma desenha o início e o leitor à sua maneira; o resto da app
// (bibliotecas, detalhe, definições) usa as mesmas peças com as cores e letras da skin.
import { ic, esc, cartaz, capaFaixa, capaGerada, duracao, falta, progresso, titulo, saudacao } from "./ui.js";
import { imagem } from "./api.js";
import { leitor, artistaDe, fmt } from "./audio.js";

const btPlay = (rotulo, acao, extra = "") => `<button class="bt p" data-acao="${acao}" ${extra}>${ic("play", 18)}${rotulo}</button>`;

function filaMusica(estado, n = 5, classe = "faixa") {
  const fila = leitor.fila.length ? leitor.fila.slice(leitor.pos, leitor.pos + n) : estado.faixas.slice(0, n);
  const base = leitor.fila.length ? leitor.pos : 0;
  return fila.map((f, i) => {
    const on = leitor.fila.length && i === 0;
    return `<button class="${classe} ${on ? "on" : ""}" data-acao="tocar-fila" data-i="${base + i}">
      ${capaFaixa(f, "40px", 6)}<span class="tt"><b>${esc(f.Name)}</b><span>${esc(artistaDe(f))}</span></span>
      ${on && leitor.tocando ? `<span class="mini-onda"><i></i><i></i><i></i><i></i></span>` : `<em>${fmt((f.RunTimeTicks || 0) / 1e7)}</em>`}</button>`;
  }).join("");
}

function linhaListaParaVer(estado, n = 12, filtro) {
  let l = estado.paraVer;
  if (filtro) l = l.filter((f) => (f.tags || []).map((t) => t.toLowerCase()).includes(filtro.toLowerCase()));
  return l.slice(0, n).map((f) => `<button class="cartaz" data-acao="${f.noDisco ? "abrir" : "para-ver"}" data-id="${f.noDisco?.Id || f.id}">
    <span class="img">${f.cover_url ? `<img src="${esc(f.cover_url)}" alt="" loading="lazy">` : capaGerada(f.title, "100%")}
    ${f.noDisco ? `<i class="selo">${ic("ok", 12)}No disco</i>` : ""}</span>
    <span class="nome">${esc(f.title)}</span><em>${esc((f.tags || []).slice(0, 2).join(" · "))}</em></button>`).join("");
}

function largoContinuar(item) {
  const fundo = imagem(item, "Backdrop", 480) || imagem(item, "Thumb", 480) || imagem(item, "Primary", 480);
  return `<button class="largo" data-acao="ver" data-id="${item.Id}">
    <span class="img">${fundo ? `<img src="${fundo}" alt="" loading="lazy">` : capaGerada(item.Name, "100%")}
      <span class="play">${ic("play", 14)}</span><span class="prog"><i style="width:${(progresso(item) * 100).toFixed(1)}%"></i></span></span>
    <b>${esc(item.SeriesName || titulo(item))}</b><span>${esc(item.SeriesName ? titulo(item) : item.ProductionYear || "")}${falta(item) ? ` · faltam ${falta(item)}` : ""}</span></button>`;
}

function destaqueDe(estado) {
  return estado.continuar.find((i) => i.Type === "Movie") || estado.continuar[0] || estado.filmes.find((f) => f.Overview) || estado.filmes[0];
}

export function controlos(t = 26) {
  return `<div class="ctl">
    <button data-acao="aleatorio" class="${leitor.aleatorio ? "liga" : ""}" aria-label="Aleatório">${ic("aleatorio", t * 0.8)}</button>
    <button data-acao="anterior" aria-label="Anterior">${ic("anterior", t)}</button>
    <button class="pp" data-acao="alternar" aria-label="Tocar ou pausar">${ic(leitor.tocando ? "pausa" : "play", t)}</button>
    <button data-acao="seguinte" aria-label="Seguinte">${ic("seguinte", t)}</button>
    <button data-acao="repetir" class="${leitor.repetir !== "nao" ? "liga" : ""}" aria-label="Repetir">${ic("repetir", t * 0.8)}${leitor.repetir === "esta" ? "<sup>1</sup>" : ""}</button></div>`;
}

export const tempos = () => `<div class="tempos"><span data-tempo>${fmt(leitor.tempo)}</span><span>${fmt(leitor.duracao)}</span></div>`;
export const barraTempo = () => `<input class="busca" type="range" min="0" max="1000" value="${leitor.duracao ? Math.round((leitor.tempo / leitor.duracao) * 1000) : 0}" data-acao="buscar" aria-label="Posição">`;


export const SKINS = {
  sala: {
    nome: "Sala escura", descricao: "Estilo Netflix: o filme em destaque a toda a largura e filas por baixo.",
    visual: "barras", cor: "#F2A93B", corFundo: "rgba(255,255,255,.16)",
    inicio(e) {
      const d = destaqueDe(e);
      const fundo = d && (imagem(d, "Backdrop", 1080) || imagem(d, "Primary", 1080));
      return `
      ${d ? `<section class="heroi">${fundo ? `<img src="${fundo}" alt="">` : ""}<div class="cx">
        <div class="eti">${ic("filme", 14)} Da tua estante</div>
        <h1>${esc(titulo(d))}</h1>
        <div class="meta">${d.CommunityRating ? `<span class="n">${ic("estrela", 14)}${d.CommunityRating.toFixed(1).replace(".", ",")}</span>` : ""}${d.ProductionYear ? `<span>${d.ProductionYear}</span>` : ""}<span>${duracao(d.RunTimeTicks)}</span>${(d.Genres || []).slice(0, 2).map((g) => `<span class="chip">${esc(g)}</span>`).join("")}</div>
        ${d.Overview ? `<p>${esc(d.Overview.slice(0, 220))}${d.Overview.length > 220 ? "…" : ""}</p>` : ""}
        <div class="bts">${btPlay(progresso(d) ? `Continuar · faltam ${falta(d)}` : "Ver agora", "ver", `data-id="${d.Id}"`)}<button class="bt s" data-acao="abrir" data-id="${d.Id}">${ic("info", 18)}Detalhes</button></div>
      </div></section>` : ""}
      <div class="filas">
        <div class="duas">
          <section class="fila"><h2>${ic("relogio", 18)}Continuar a ver</h2>
            <div class="linha">${e.continuar.length ? e.continuar.slice(0, 2).map(largoContinuar).join("") : `<p class="nada">Quando começares um filme, aparece aqui.</p>`}</div></section>
          <section class="fila"><h2>${ic("musica", 18)}A tocar e a seguir<a class="ver" href="#/musica">${e.contagens.SongCount} faixas ${ic("seta", 14)}</a></h2>
            <div class="lista-f">${filaMusica(e, 4)}</div></section>
        </div>
        ${e.paraVer.length ? `<section class="fila"><h2>${ic("marcador", 18)}Da tua lista para ver <small>${e.paraVer.length} guardados</small><a class="ver" href="#/para-ver">Ver todos ${ic("seta", 14)}</a></h2>
          <div class="linha rolar">${linhaListaParaVer(e, 14)}</div></section>` : ""}
        ${e.filmes.length ? `<section class="fila"><h2>${ic("filme", 18)}Filmes no disco<a class="ver" href="#/filmes">Ver todos ${ic("seta", 14)}</a></h2>
          <div class="linha rolar">${e.filmes.slice(0, 14).map((f) => `<button class="cartaz" data-acao="abrir" data-id="${f.Id}"><span class="img">${cartaz(f)}</span><span class="nome">${esc(titulo(f))}</span><em>${f.ProductionYear || ""}</em></button>`).join("")}</div></section>` : ""}
      </div>`;
    },
  },

  estante: {
    nome: "Estante", descricao: "Clara e calma. Começa por “O que te apetece?” e a música toca num vinil.",
    visual: "espelho", cor: "#2F6B4F", corFundo: "#D6D7D2",
    inicio(e) {
      const ouvir = e.modo === "ouvir";
      const d = destaqueDe(e);
      const humores = e.humores;
      const filtro = e.humor || humores[0]?.nome;
      const f = leitor.faixa || e.faixas[0];
      const esquerda = ouvir ? `
        <div class="sub">${ic("musica", 18)}Toda a música <small>${e.contagens.SongCount} faixas</small></div>
        <div class="bts" style="margin-bottom:16px">${btPlay("Tocar tudo", "tocar-tudo")}<button class="bt s" data-acao="tocar-aleatorio">${ic("aleatorio", 16)}Aleatório</button></div>
        <div class="artistas">${e.artistas.slice(0, 10).map((a) => `<button class="artista" data-acao="tocar-artista" data-nome="${esc(a.nome)}">${capaGerada(a.nome, "100%", 999)}<b>${esc(a.nome)}</b><span>${a.n} faixas</span></button>`).join("")}</div>`
      : `
        ${d ? `<div class="dest"><span class="img">${cartaz(d)}</span>
          <div class="tx"><div class="ce">${ic("relogio", 14)}${progresso(d) ? "Começaste a ver" : "Na tua estante"}</div>
            <h2>${esc(titulo(d))}</h2>
            <div class="meta">${[d.ProductionYear, duracao(d.RunTimeTicks), ...(d.Genres || []).slice(0, 2)].filter(Boolean).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>
            ${d.Overview ? `<p>${esc(d.Overview.slice(0, 200))}${d.Overview.length > 200 ? "…" : ""}</p>` : ""}
            <div class="barra">${progresso(d) ? `<div class="pr"><i style="width:${(progresso(d) * 100).toFixed(1)}%"></i></div><small>faltam ${falta(d)}</small>` : ""}
            <div class="bts">${btPlay(progresso(d) ? "Continuar" : "Ver agora", "ver", `data-id="${d.Id}"`)}<button class="bt s" data-acao="abrir" data-id="${d.Id}">${ic("info", 16)}Detalhes</button></div></div>
          </div></div>` : ""}
        ${filtro ? `<div class="sub">${ic("marcador", 18)}${esc(filtro)} na tua lista <small>${humores.find((h) => h.nome === filtro)?.n || 0} por ver</small></div>
        <div class="prateleira">${linhaListaParaVer(e, 5, filtro)}</div>` : e.filmes.length ? `<div class="sub">${ic("filme", 18)}No disco <small>${e.filmes.length} ${e.filmes.length === 1 ? "filme" : "filmes"}</small></div>
        <div class="prateleira">${e.filmes.slice(0, 5).map((f) => `<button class="cartaz" data-acao="abrir" data-id="${f.Id}"><span class="img">${cartaz(f)}</span><span class="nome">${esc(titulo(f))}</span><em>${f.ProductionYear || ""}</em></button>`).join("")}</div>` : ""}`;
      return `<div class="cab-ini"><div><div class="eti">${saudacao()}</div><h1>O que te apetece?</h1></div>
        <div class="modo"><button class="${ouvir ? "" : "on"}" data-acao="modo" data-modo="ver">${ic("filme", 18)}Ver</button><button class="${ouvir ? "on" : ""}" data-acao="modo" data-modo="ouvir">${ic("musica", 18)}Ouvir</button></div></div>
        ${ouvir ? "" : `<div class="humores">${humores.map((h) => `<button class="h ${h.nome === filtro ? "on" : ""}" data-acao="humor" data-nome="${esc(h.nome)}">${esc(h.nome)}<b>${h.n}</b></button>`).join("")}</div>`}
        <div class="grelha"><div>${esquerda}</div>
          <div class="col">
            <div class="cart leitor-cart">${f ? `<button class="disco" data-acao="abrir-leitor"><span class="vinil ${leitor.tocando ? "gira" : ""}"><span>${capaFaixa(f, "100%", 999)}</span></span><span><b>${esc(f.Name)}</b><span>${esc(artistaDe(f))}${f.Album ? "<br>" + esc(f.Album) : ""}</span></span></button>
              <canvas class="vis" data-vis style="height:40px"></canvas>${tempos()}${controlos(20)}` : `<p class="nada">Sem música.</p>`}</div>
            <div class="cart"><div class="sub" style="margin-bottom:4px">${ic("lista", 18)}A seguir</div><div class="lista-f">${filaMusica(e, 5, "fx")}</div></div>
          </div></div>`;
    },
  },

  radio: {
    nome: "Rádio", descricao: "A música manda: o ecrã ganha a cor da faixa e um visual líquido mexe com o som.",
    visual: "liquido", cor: "#E8735A", corFundo: "rgba(251,237,232,.18)",
    inicio(e) {
      if (e.modo === "ver") {
        return `<div class="radio-ver"><h1>Ver</h1>
          ${e.continuar.length ? `<section class="fila"><h2>${ic("relogio", 14)}Continuar</h2><div class="linha">${e.continuar.slice(0, 3).map(largoContinuar).join("")}</div></section>` : ""}
          <section class="fila"><h2>${ic("filme", 14)}No disco</h2><div class="grelha-c">${e.filmes.map((f) => `<button class="cartaz" data-acao="abrir" data-id="${f.Id}"><span class="img">${cartaz(f)}</span><span class="nome">${esc(titulo(f))}</span></button>`).join("")}</div></section>
          ${e.paraVer.length ? `<section class="fila"><h2>${ic("marcador", 14)}Para ver</h2><div class="linha rolar">${linhaListaParaVer(e, 14)}</div></section>` : ""}</div>`;
      }
      const f = leitor.faixa || e.faixas[0];
      const d = destaqueDe(e);
      const fundo = d && (imagem(d, "Backdrop", 600) || imagem(d, "Primary", 600));
      return `<div class="radio">
        <section class="palco">
          <div class="liq"><canvas data-vis="liquido"></canvas><button class="capa" data-acao="${leitor.faixa ? "abrir-leitor" : "tocar-tudo"}">${f ? capaFaixa(f, "min(232px,52vw)", 16) : ""}</button></div>
          ${f ? `<div class="info"><div><div class="eti">${leitor.faixa ? "A tocar" : "Pronto a tocar"} · ${e.contagens.SongCount} faixas</div><h1>${esc(f.Name)}</h1><div class="art">${esc(artistaDe(f))}${f.Album ? " · " + esc(f.Album) : ""}</div></div>
            ${leitor.faixa ? controlos(26) : `<div class="ctl">${btPlay("Tocar tudo", "tocar-tudo")}</div>`}</div>
          ${barraTempo()}${tempos()}` : `<p class="nada">Ainda não há música na biblioteca.</p>`}
        </section>
        <aside class="lado-r">
          ${d ? `<div class="bloco"><h2>${ic("filme", 14)}Para esta noite</h2>
            <button class="noite" data-acao="ver" data-id="${d.Id}">${fundo ? `<img src="${fundo}" alt="">` : ""}<span class="tx"><b>${esc(titulo(d))}</b><span>${[d.ProductionYear, duracao(d.RunTimeTicks), progresso(d) ? "faltam " + falta(d) : ""].filter(Boolean).join(" · ")}</span></span><span class="pl">${ic("play", 16)}</span></button></div>` : ""}
          <div class="bloco"><h2>${ic("lista", 14)}A seguir</h2><div class="lista-f">${filaMusica(e, 5, "fx")}</div></div>
          <div class="ests"><a class="est" href="#/musica"><b>${e.contagens.SongCount}</b><span>${ic("musica", 12)}faixas</span></a><a class="est" href="#/filmes"><b>${e.contagens.MovieCount}</b><span>${ic("filme", 12)}filmes</span></a>${e.temLista ? `<a class="est" href="#/para-ver"><b>${e.paraVer.length}</b><span>${ic("marcador", 12)}por ver</span></a>` : `<a class="est" href="#/series"><b>${e.contagens.SeriesCount}</b><span>${ic("tv", 12)}séries</span></a>`}</div>
        </aside></div>`;
    },
  },
};

export const ORDEM = ["sala", "estante", "radio"];
