/* ================= Painel FP&A · portal (login, ponte com o banco e carga) =================
   - Login: e-mail com convite → código por e-mail → autenticador (dois fatores). Sem os dois fatores o banco não libera nada.
   - Dados: o painel pede ao Supabase só o que a pessoa pode ver (funções painel_*); o filtro é feito no banco.
   - window.claude: imitação do que o painel usava no Claude (db, user, downloads), agora sobre o Supabase.
   - #carga: tela do administrador para subir um novo modelo (arquivo modelo_painel_*.json.gz). */
(function () {
  'use strict';
  const CFG = window.VFPA_CONFIG || {};
  const ROWKEYS = ['t', 'm', 'd', 'a', 'hn', 'hr', 'cc', 'fo', 'lo', 'ob', 'rg', 'ap', 'e', 'aj', 'fx', 'fi', 'v'];
  const DICS = ['hn', 'hr', 'fo', 'lo', 'ob'];
  const RESTRITO = ['ai', 'est', 'control', 'control_total', 'fdp'];
  const normV = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------------- preparo da carga (função pura, testada fora do navegador) ---------------- */
  function prepararCarga(pkg) {
    const D = pkg && pkg.D; const T = pkg && pkg.T; const CONJ = (pkg && pkg.CONJ) || {};
    if (!D || !D.rows || !Array.isArray(D.acc)) throw new Error('arquivo sem o modelo do painel (D)');
    const r = D.rows; const n = r.v.length;
    ROWKEYS.forEach((k) => { if (!Array.isArray(r[k]) || r[k].length !== n) throw new Error('coluna ausente no modelo: ' + k); });
    const conjN = new Map(Object.entries(CONJ).map(([g, c]) => [normV(g), normV(c)]));
    const accGer = D.acc.map((a) => normV(a[3]));
    const accConj = accGer.map((g) => conjN.get(g) || '');
    const ccN = D.cc.map(normV); const rgN = D.rg.map(normV); const apN = D.ap.map(normV);
    const linhas = new Array(n);
    for (let i = 0; i < n; i++) {
      linhas[i] = [i, ccN[r.cc[i]] || '', rgN[r.rg[i]] || '', apN[r.ap[i]] || '', accGer[r.a[i]] || '', accConj[r.a[i]] || '', ROWKEYS.map((k) => r[k][i])];
    }
    const meta = {}; const restrito = {}; const dics = {}; const dicLen = {};
    Object.keys(D).forEach((k) => {
      if (k === 'rows') return;
      if (RESTRITO.includes(k)) restrito[k] = D[k];
      else if (DICS.includes(k)) { dics[k] = D[k]; dicLen[k] = D[k].length; }
      else meta[k] = D[k];
    });
    meta.__rowkeys = ROWKEYS; meta.__dicLen = dicLen;
    return { meta, restrito, tr: T || null, dics, linhas, n };
  }

  /* ---------------- montagem do modelo que o painel espera ---------------- */
  function montarModelo(pm, partes, dic) {
    const meta = pm.meta || {}; const keys = meta.__rowkeys || ROWKEYS;
    const D = {};
    Object.keys(meta).forEach((k) => { if (!k.startsWith('__')) D[k] = meta[k]; });
    const R = pm.restrito || {};
    D.ai = R.ai || null; D.est = R.est || null; D.control = R.control || []; D.control_total = R.control_total || 0; D.fdp = R.fdp || [];
    DICS.forEach((k) => {
      const len = (meta.__dicLen || {})[k] || 0; const a = new Array(len).fill('');
      const src = (dic || {})[k] || {}; Object.keys(src).forEach((ix) => { a[+ix] = src[ix]; });
      D[k] = a;
    });
    const rows = {}; keys.forEach((k) => { rows[k] = []; });
    partes.forEach((lista) => lista.forEach(([, arr]) => { for (let j = 0; j < keys.length; j++) rows[keys[j]].push(arr[j]); }));
    D.rows = rows;
    return D;
  }

  // exposto para testes
  window.__VFPA_PURO = { prepararCarga, montarModelo, normV, ROWKEYS };
  if (window.__VFPA_SO_PURO) return;

  /* ---------------- cliente ---------------- */
  const configurado = CFG.url && !/SEU-PROJETO/.test(CFG.url) && CFG.anonKey && !/COLE_AQUI/.test(CFG.anonKey);
  const sb = configurado && window.supabase ? window.supabase.createClient(CFG.url, CFG.anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' } }) : null;
  let __pronto; const V = { sb, eu: null, meta: null, pronto: new Promise((r) => { __pronto = r; }) };
  window.VFPA = V;

  async function rpc(fn, args) {
    const { data, error } = await sb.rpc(fn, args || {});
    if (error) { const e = new Error(error.message || 'erro'); e.code = error.code; e.raw = error; throw e; }
    return data;
  }

  /* ---------------- interface do login ---------------- */
  const css = `
  #vfpaGate{position:fixed;inset:0;z-index:9999;background:#0D1C3B;display:flex;align-items:center;justify-content:center;font-family:Montserrat,Arial,sans-serif}
  #vfpaGate .card{background:#fff;border-radius:14px;width:min(420px,92vw);padding:30px 30px 24px;box-shadow:0 20px 60px rgba(0,0,0,.35);color:#34404F}
  #vfpaGate .brand{font-size:11px;letter-spacing:.18em;font-weight:700;color:#00A99D;margin-bottom:6px}
  #vfpaGate h1{font-family:'Playfair Display',Georgia,serif;font-size:24px;color:#0D1C3B;margin:0 0 4px}
  #vfpaGate p{font-size:13.5px;line-height:1.5;margin:10px 0}
  #vfpaGate label{display:block;font-size:12px;font-weight:600;color:#0D1C3B;margin:14px 0 6px}
  #vfpaGate input{width:100%;box-sizing:border-box;font:inherit;font-size:15px;padding:11px 12px;border:1px solid #C9D1CE;border-radius:8px}
  #vfpaGate input.code{letter-spacing:.3em;font-size:20px;text-align:center}
  #vfpaGate button{margin-top:16px;width:100%;padding:12px;border:0;border-radius:8px;background:#00897F;color:#fff;font:inherit;font-weight:600;font-size:14px;cursor:pointer}
  #vfpaGate button.link{background:none;color:#007A70;margin-top:8px;padding:6px;font-weight:500;font-size:12.5px}
  #vfpaGate button:disabled{opacity:.6;cursor:default}
  #vfpaGate .msg{font-size:12.5px;margin-top:10px;min-height:1em}
  #vfpaGate .msg.bad{color:#B42318} #vfpaGate .msg.ok{color:#067647}
  #vfpaGate .qr{display:flex;justify-content:center;margin:10px 0}
  #vfpaGate .qr img{width:180px;height:180px}
  #vfpaGate .secret{font-family:monospace;font-size:12px;background:#EEF3F2;padding:6px 8px;border-radius:6px;word-break:break-all;text-align:center}
  #vfpaGate .foot{font-size:11px;color:#677284;margin-top:16px;text-align:center}
  #vfpaGate .bar{height:6px;background:#EEF3F2;border-radius:3px;overflow:hidden;margin-top:12px}
  #vfpaGate .bar i{display:block;height:100%;background:#00C2B2;width:0;transition:width .2s}
  #vfpaGate .log{font-size:12px;max-height:180px;overflow:auto;background:#F5F7F6;border-radius:6px;padding:8px;margin-top:10px;white-space:pre-wrap}
  #vfpaUser{position:fixed;right:10px;bottom:10px;z-index:9000;font:12px Montserrat,Arial,sans-serif;background:#0D1C3B;color:#fff;border-radius:16px;padding:6px 12px;opacity:.85;display:flex;gap:10px;align-items:center}
  #vfpaUser button{background:none;border:0;color:#7FE3DA;cursor:pointer;font:inherit;padding:0}
  #vfpaReg{position:fixed;inset:0;z-index:9998;background:rgba(13,28,59,.55);display:flex;align-items:flex-start;justify-content:center;padding:40px 16px;overflow:auto;font-family:Montserrat,Arial,sans-serif}
  #vfpaReg .rg{background:#fff;border-radius:12px;max-width:900px;width:100%;padding:20px 24px;color:#34404F;font-size:13px}
  #vfpaReg .rgh{display:flex;justify-content:space-between;align-items:center;font-size:16px;color:#0D1C3B;margin-bottom:6px}
  #vfpaReg .rgh button{border:1px solid #C9D1CE;background:#fff;border-radius:6px;padding:6px 12px;cursor:pointer;font:inherit;font-size:12px}
  #vfpaReg h4{margin:16px 0 6px;color:#0D1C3B}
  #vfpaReg table{width:100%;border-collapse:collapse}
  #vfpaReg th{background:#0D1C3B;color:#fff;text-align:left;padding:6px 8px;font-weight:600;font-size:12px}
  #vfpaReg td{border-bottom:1px solid #E8E6E0;padding:6px 8px;vertical-align:top}
  #vfpaReg small{color:#677284}
  #vfpaReg .rgs{font-size:12px;color:#677284;margin-top:8px}
  `;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  let gate = null;
  function tela(html) {
    if (!gate) { gate = document.createElement('div'); gate.id = 'vfpaGate'; document.body.appendChild(gate); }
    gate.hidden = false;
    gate.innerHTML = `<div class="card"><div class="brand">VULP AIR · CONTROLADORIA</div>${html}<div class="foot">Painel Gerencial FP&amp;A · acesso só com convite</div></div>`;
    return gate;
  }
  const fechar = () => { if (gate) { gate.hidden = true; gate.innerHTML = ''; } };
  const msg = (t, cls) => { const m = gate && gate.querySelector('.msg'); if (m) { m.className = 'msg ' + (cls || ''); m.innerHTML = t; } };
  const traduz = (e) => {
    const t = String((e && e.message) || e || '');
    if (/convite|hook|403|not allowed|Signups not allowed/i.test(t)) return 'Este e-mail não tem convite para o painel. Fale com a Controladoria.';
    if (/expired|invalid|Token has expired/i.test(t)) return 'Código inválido ou vencido. Peça um novo.';
    if (/rate|seconds|security purposes/i.test(t)) return 'Aguarde alguns segundos antes de pedir outro código.';
    return esc(t);
  };

  const DOMINIO = CFG.dominio || 'vulpair.com.br';
  function telaGoogle(aviso) {
    tela(`<h1>Entrar</h1><p>Use sua conta Google da Vulp (@${esc(DOMINIO)}).</p>
      <button id="vfG">Entrar com Google</button>
      <button type="button" class="link" id="vfX">Entrar com código por e-mail</button><div class="msg"></div>`);
    if (aviso) msg(aviso, 'bad');
    gate.querySelector('#vfX').onclick = () => telaEmail();
    gate.querySelector('#vfG').onclick = async () => {
      msg('Abrindo o Google…');
      const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname, queryParams: { hd: DOMINIO, prompt: 'select_account' } } });
      if (error) msg(traduz(error), 'bad');
    };
  }
  function telaEmail(pre) {
    tela(`<h1>Entrar com código</h1><p>Informe seu e-mail da Vulp. Você recebe um código e depois confirma no aplicativo autenticador.</p>
      <form id="vfF"><label>E-mail</label><input id="vfE" type="email" autocomplete="email" required value="${esc(pre || '')}">
      <button id="vfB">Enviar código</button><button type="button" class="link" id="vfGo">Voltar para entrar com Google</button><div class="msg"></div></form>`);
    gate.querySelector('#vfGo').onclick = () => telaGoogle();
    gate.querySelector('#vfF').onsubmit = async (ev) => {
      ev.preventDefault(); const email = gate.querySelector('#vfE').value.trim().toLowerCase(); const b = gate.querySelector('#vfB'); b.disabled = true; msg('Enviando…');
      const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
      b.disabled = false;
      if (error) { msg(traduz(error), 'bad'); return; }
      telaCodigo(email);
    };
  }
  function telaCodigo(email) {
    tela(`<h1>Código</h1><p>Enviamos um código para <b>${esc(email)}</b>. Ele vale por alguns minutos.</p>
      <form id="vfF"><label>Código recebido</label><input id="vfC" class="code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" required>
      <button id="vfB">Entrar</button><button type="button" class="link" id="vfV">Usar outro e-mail ou pedir novo código</button><div class="msg"></div></form>`);
    gate.querySelector('#vfC').focus();
    gate.querySelector('#vfV').onclick = () => telaEmail(email);
    gate.querySelector('#vfF').onsubmit = async (ev) => {
      ev.preventDefault(); const token = gate.querySelector('#vfC').value.replace(/\D/g, ''); const b = gate.querySelector('#vfB'); b.disabled = true; msg('Conferindo…');
      const { error } = await sb.auth.verifyOtp({ email, token, type: 'email' });
      b.disabled = false;
      if (error) { msg(traduz(error), 'bad'); return; }
      segundoFator();
    };
  }
  async function segundoFator() {
    const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal && aal.currentLevel === 'aal2') return entrar();
    if (aal && (aal.currentAuthenticationMethods || []).some((m) => m.method === 'oauth')) {
      const { data: u } = await sb.auth.getUser();
      const em = String((u && u.user && u.user.email) || '').toLowerCase();
      if (!em.endsWith('@' + DOMINIO)) { await sb.auth.signOut(); return telaGoogle(`Use uma conta @${DOMINIO}.`); }
      return entrar();
    }
    const { data: fs, error } = await sb.auth.mfa.listFactors();
    if (error) { tela(`<h1>Erro</h1><div class="msg bad">${traduz(error)}</div>`); return; }
    const totp = (fs && fs.totp || []).find((f) => f.status === 'verified');
    if (totp) return telaTotp(totp.id, false);
    // limpa cadastros pela metade e cadastra o autenticador
    for (const f of (fs && fs.all) || []) { if (f.status !== 'verified') { try { await sb.auth.mfa.unenroll({ factorId: f.id }); } catch (e) { /* segue */ } } }
    const en = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Autenticador ' + new Date().toISOString().slice(0, 10) });
    if (en.error) { tela(`<h1>Erro</h1><div class="msg bad">${traduz(en.error)}</div>`); return; }
    telaTotp(en.data.id, en.data.totp);
  }
  function telaTotp(factorId, novo) {
    tela(`<h1>${novo ? 'Cadastre o autenticador' : 'Autenticador'}</h1>
      ${novo ? `<p>Primeiro acesso: abra o Google Authenticator ou o Microsoft Authenticator, toque em <b>+</b> e leia o QR code.</p>
        <div class="qr"><img alt="QR code" src="${esc(novo.qr_code)}"></div><p style="font-size:12px">Sem câmera? Digite esta chave no aplicativo:</p><div class="secret">${esc(novo.secret)}</div>`
        : '<p>Digite o código de 6 dígitos do seu aplicativo autenticador.</p>'}
      <form id="vfF"><label>Código do aplicativo</label><input id="vfC" class="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required>
      <button id="vfB">Confirmar</button><button type="button" class="link" id="vfS">Sair</button><div class="msg"></div></form>`);
    gate.querySelector('#vfC').focus();
    gate.querySelector('#vfS').onclick = sair;
    gate.querySelector('#vfF').onsubmit = async (ev) => {
      ev.preventDefault(); const code = gate.querySelector('#vfC').value.replace(/\D/g, ''); const b = gate.querySelector('#vfB'); b.disabled = true; msg('Conferindo…');
      const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code });
      b.disabled = false;
      if (error) { msg(traduz(error), 'bad'); return; }
      entrar();
    };
  }
  async function sair() { try { await sb.auth.signOut(); } catch (e) { /* segue */ } location.hash = ''; location.reload(); }
  V.sair = sair;

  async function entrar() {
    tela('<h1>Entrando…</h1><p>Conferindo seu acesso.</p><div class="msg"></div>');
    try { V.eu = await rpc('eu'); }
    catch (e) {
      tela(`<h1>Acesso não liberado</h1><p>Seu login funcionou, mas seu e-mail não está ativo no painel.</p><p>Fale com a Controladoria.</p><button id="vfS">Sair</button>`);
      gate.querySelector('#vfS').onclick = sair; return;
    }
    const chip = document.createElement('div'); chip.id = 'vfpaUser';
    chip.innerHTML = `<span>${esc(V.eu.nome || V.eu.email)}</span>${V.eu.admin ? '<button data-r="1">Registro</button><button data-c="1">Carga</button>' : ''}<button data-s="1">Sair</button>`;
    chip.querySelector('[data-s]').onclick = sair;
    const cb = chip.querySelector('[data-c]'); if (cb) cb.onclick = () => { location.hash = 'carga'; location.reload(); };
    const rb = chip.querySelector('[data-r]'); if (rb) rb.onclick = telaRegistro;
    document.body.appendChild(chip);
    if (V.eu.admin && (location.hash || '').startsWith('#carga')) return telaCarga();
    try { V.meta = await rpc('painel_meta'); }
    catch (e) {
      tela(`<h1>Sem dados liberados</h1><p>Seu e-mail ainda não está em nenhum grupo de acesso do painel.</p><p>Fale com a Controladoria.</p><button id="vfS">Sair</button>`);
      gate.querySelector('#vfS').onclick = sair; return;
    }
    if (!V.meta.meta) {
      if (V.eu.admin) return telaCarga('O banco ainda não tem dados. Suba o arquivo do modelo para começar.');
      tela('<h1>Painel sem dados</h1><p>A base ainda não foi carregada. Tente mais tarde.</p>'); return;
    }
    fechar();
    registrar('entrada', '');
    vigiarAbas();
    __pronto(V.meta);
    window.__vfpaReady = true;
    if (typeof window.__fpaInit === 'function') window.__fpaInit();
  }

  /* ---------------- modelo vindo do banco ---------------- */
  V.model = async function () {
    const pm = await V.pronto;
    const n = pm.n || 0; const passo = 20000; const faixas = [];
    for (let de = 0; de < n; de += passo) faixas.push([de, Math.min(n, de + passo)]);
    const [dic, ...partes] = await Promise.all([rpc('painel_dic'), ...faixas.map(([de, ate]) => rpc('painel_linhas', { p_de: de, p_ate: ate }))]);
    return montarModelo(pm, partes, dic);
  };
  V.tr = async function () {
    const pm = await V.pronto;   // espera o login; a aba só existe para acesso total
    if (!pm.total) return new Promise(() => {});
    const t = await rpc('painel_tr'); if (!t) throw new Error('base da aba TR ausente'); return t;
  };

  /* ---------------- window.claude (imitação sobre o Supabase) ---------------- */
  function snap(caminho, row) { return { id: caminho, exists: !!row, data: () => (row ? row.dados : undefined) }; }
  function docRef(path) {
    return {
      async get() {
        if (path === 'acl/config' && !(V.eu && V.eu.admin)) { const c = await rpc('acl_minha_config'); return { exists: true, data: () => c }; }
        const { data, error } = await sb.from('docs').select('dados').eq('caminho', path).maybeSingle();
        if (error) throw error; return snap(path, data);
      },
      async set(obj) {
        const { error } = await sb.from('docs').upsert({ caminho: path, dados: obj }, { onConflict: 'caminho' });
        if (error) { const e = new Error(error.message); e.code = 'denied'; throw e; }
        const col = path.split('/')[0]; (OUVINTES[col] || []).forEach((f) => f());
      },
    };
  }
  const OUVINTES = {};
  function colRef(name) {
    const ler = async () => {
      const { data, error } = await sb.from('docs').select('caminho,dados').like('caminho', name + '/%');
      if (error) throw error;
      return { docs: (data || []).map((x) => ({ id: x.caminho.slice(name.length + 1), data: () => x.dados })) };
    };
    return {
      get: ler,
      onSnapshot(cb, onErr) {
        let vivo = true;
        const rodar = async () => { if (!vivo) return; try { cb(await ler()); } catch (e) { if (onErr) onErr(e); } };
        (OUVINTES[name] = OUVINTES[name] || []).push(rodar);
        rodar(); const t = setInterval(rodar, 60000);
        return () => { vivo = false; clearInterval(t); };
      },
    };
  }
  const nomeDe = (email) => String(email || '').split('@')[0].split(/[._-]+/).filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1)).join(' ');
  const userApi = {
    async me() { const e = V.eu || {}; return { id: e.id, email: e.email, name: e.nome || nomeDe(e.email), canEdit: !!e.admin }; },
    async id() { return V.eu && V.eu.id; },
    async can() { return true; },
    async search(q) { const r = await rpc('perfis_busca', { q: String(q || '') }); return (r || []).map((x) => ({ id: x.id, name: x.name === x.email ? nomeDe(x.email) : x.name, email: x.email })); },
    async profiles(ids) {
      const uu = (ids || []).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
      const r = uu.length ? await rpc('perfis_nomes', { ids: uu }) : {};
      const o = {}; Object.keys(r || {}).forEach((k) => { const p = r[k]; o[k] = { name: p.name === p.email ? nomeDe(p.email) : p.name, email: p.email }; });
      return o;
    },
  };
  const downloads = {
    async save({ filename, data }) {
      registrar('exportou', filename);
      const blob = data instanceof Blob ? data : new Blob([data], { type: /\.csv$/i.test(filename) ? 'text/csv;charset=utf-8' : 'application/octet-stream' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    },
  };
  window.claude = { use: async (nm) => (nm === 'db' ? { doc: docRef, collection: colRef } : nm === 'user' ? userApi : nm === 'downloads' ? downloads : null) };

  /* ---------------- registro de acessos ---------------- */
  function registrar(evento, detalhe) { if (sb && V.eu) sb.rpc('registrar', { p_evento: evento, p_detalhe: String(detalhe || '').slice(0, 200) }).then(() => {}, () => {}); }
  V.registrar = registrar;
  function vigiarAbas() {
    const vistas = new Set();
    document.addEventListener('click', (e) => {
      const t = e.target.closest && e.target.closest('nav.tabs [data-tab]'); if (!t) return;
      const k = t.dataset.tab; if (vistas.has(k)) return; vistas.add(k); registrar('aba', (t.textContent || k).trim());
    }, true);
  }
  async function telaRegistro() {
    let R;
    try { R = await rpc('acessos_lista', { p_dias: 90 }); } catch (e) { alert('Não foi possível ler o registro: ' + e.message); return; }
    const dt = (s) => (s ? new Date(s).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
    const nome = (em) => String(em || '').split('@')[0].split(/[._-]+/).filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1)).join(' ');
    const linhasP = (R.pessoas || []).map((p) => `<tr><td>${esc(nome(p.email))}<br><small>${esc(p.email)}</small></td><td>${dt(p.ultimo)}</td><td style="text-align:right">${p.entradas || 0}</td><td style="text-align:right">${p.exportacoes || 0}</td></tr>`).join('');
    const linhasE = (R.eventos || []).map((x) => `<tr><td>${dt(x.quando)}</td><td>${esc(nome(x.email))}</td><td>${esc(x.evento)}</td><td>${esc(x.detalhe || '')}</td></tr>`).join('');
    const sem = (R.sem_acesso || []).map((e) => esc(e)).join(', ');
    const box = document.createElement('div'); box.id = 'vfpaReg';
    box.innerHTML = `<div class="rg"><div class="rgh"><b>Registro de acessos · últimos 90 dias</b><button data-x="1">Fechar</button></div>
      <h4>Por pessoa</h4><table><thead><tr><th>Pessoa</th><th>Último acesso</th><th>Entradas</th><th>Exportações</th></tr></thead><tbody>${linhasP || '<tr><td colspan="4">Ninguém entrou ainda.</td></tr>'}</tbody></table>
      ${sem ? `<p class="rgs">Na lista de acesso e ainda sem entrada: ${sem}</p>` : ''}
      <h4>Últimos eventos</h4><table><thead><tr><th>Quando</th><th>Pessoa</th><th>O quê</th><th>Detalhe</th></tr></thead><tbody>${linhasE}</tbody></table></div>`;
    box.querySelector('[data-x]').onclick = () => box.remove();
    box.addEventListener('click', (e) => { if (e.target === box) box.remove(); });
    document.body.appendChild(box);
  }

  /* ---------------- tela de carga (admin) ---------------- */
  function telaCarga(aviso) {
    tela(`<h1>Carga da base</h1>
      ${aviso ? `<p><b>${esc(aviso)}</b></p>` : ''}
      <p>Escolha o arquivo <b>modelo_painel_….json.gz</b> gerado na atualização da base. Ele substitui tudo o que está no banco.</p>
      ${V.meta && V.meta.carga ? `<p style="font-size:12px">Última carga: ${esc(new Date(V.meta.carga.em).toLocaleString('pt-BR'))} · ${esc(V.meta.carga.arquivo || '')}</p>` : ''}
      <label>Arquivo do modelo</label><input id="vfA" type="file" accept=".gz,.json">
      <button id="vfB">Carregar</button><button type="button" class="link" id="vfP">Voltar ao painel</button>
      <div class="bar"><i id="vfBar"></i></div><div class="msg"></div><div class="log" id="vfLog" hidden></div>`);
    gate.querySelector('#vfP').onclick = () => { location.hash = ''; location.reload(); };
    gate.querySelector('#vfB').onclick = async () => {
      const f = gate.querySelector('#vfA').files[0]; if (!f) { msg('Escolha o arquivo.', 'bad'); return; }
      const b = gate.querySelector('#vfB'); b.disabled = true; const lg = gate.querySelector('#vfLog'); lg.hidden = false;
      const log = (t) => { lg.textContent += t + '\n'; lg.scrollTop = 1e9; };
      const bar = (p) => { gate.querySelector('#vfBar').style.width = Math.round(p * 100) + '%'; };
      try {
        log('Lendo o arquivo…');
        let txt;
        if (/\.gz$/i.test(f.name)) txt = await new Response(f.stream().pipeThrough(new DecompressionStream('gzip'))).text();
        else txt = await f.text();
        const P = prepararCarga(JSON.parse(txt));
        log(`Modelo com ${P.n.toLocaleString('pt-BR')} linhas.`);
        const cid = await rpc('carga_inicio', { p_arquivo: f.name }); log('Banco limpo. Enviando…');
        await rpc('carga_modelo', { p_chave: 'meta', p_dados: P.meta });
        await rpc('carga_modelo', { p_chave: 'restrito', p_dados: P.restrito });
        if (P.tr) await rpc('carga_modelo', { p_chave: 'tr', p_dados: P.tr });
        log('Dicionários…');
        for (const k of Object.keys(P.dics)) { const a = P.dics[k]; for (let de = 0; de < a.length; de += 5000) await rpc('carga_dic', { p_k: k, p_vals: a.slice(de, de + 5000), p_de: de }); }
        const L = P.linhas; const passo = 4000; let feito = 0;
        for (let de = 0; de < L.length; de += passo) { await rpc('carga_linhas', { p_rows: L.slice(de, de + passo) }); feito = Math.min(L.length, de + passo); bar(feito / L.length); }
        const fim = await rpc('carga_fim', { p_id: cid });
        log(`Pronto: ${fim.linhas.toLocaleString('pt-BR')} linhas, ${fim.dic.toLocaleString('pt-BR')} textos, partes ${fim.modelo.join(', ')}.`);
        if (fim.linhas !== P.n) throw new Error(`o banco tem ${fim.linhas} linhas e o arquivo tem ${P.n}`);
        msg('✓ Carga concluída.', 'ok'); bar(1);
      } catch (e) { msg('Falhou: ' + traduz(e) + '. Rode a carga de novo.', 'bad'); log(String(e && e.stack || e)); }
      b.disabled = false;
    };
  }

  /* ---------------- início ---------------- */
  async function iniciar() {
    if (!sb) { tela('<h1>Portal não configurado</h1><p>Preencha o endereço e a chave do Supabase no arquivo <b>config.js</b>.</p>'); return; }
    const qs = new URLSearchParams(location.search + '&' + location.hash.replace(/^#/, ''));
    const erro = qs.get('error_description');
    const { data } = await sb.auth.getSession();
    if (location.search) history.replaceState(null, '', location.pathname + (location.hash.includes('error') ? '' : location.hash));
    if (erro) return telaGoogle(/convite|403/i.test(erro) ? 'Este e-mail não tem convite para o painel. Fale com a Controladoria.' : erro);
    if (!data || !data.session) return telaGoogle();
    return segundoFator();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
