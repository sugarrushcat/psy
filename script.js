// ==========================================
// 🛡️ PROTEÇÃO DO FRONT-END
// ==========================================
(() => {
    document.addEventListener('contextmenu', e => e.preventDefault());
    document.addEventListener('keydown', e => {
        if (e.key === 'F12' || e.keyCode === 123) e.preventDefault();
        if (e.ctrlKey || e.metaKey) {
            const k = e.key.toLowerCase();
            if (['s', 'u'].includes(k) || (e.shiftKey && ['i', 'c', 'j'].includes(k))) {
                e.preventDefault();
            }
        }
    });
})();

// ==========================================
// ☁️ INICIALIZAÇÃO DO FIREBASE
// ==========================================
const firebaseConfig = {
    apiKey: "AIzaSyCVi6x6Ou9d66ww5ozZKKLWAE5GYqIBRHU",
    authDomain: "painel-stats.firebaseapp.com",
    databaseURL: "https://painel-stats-default-rtdb.firebaseio.com",
    projectId: "painel-stats",
    storageBucket: "painel-stats.firebasestorage.app",
    messagingSenderId: "116237694290",
    appId: "1:116237694290:web:b6f47418990473deea368b"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.database();

// ==========================================
// 🛠️ FUNÇÕES AUXILIARES (HELPERS)
// ==========================================
const $ = id => document.getElementById(id);
const $val = id => $(id) ? $(id).value.trim() : '';
const $set = (id, val) => { if ($(id)) $(id).value = val; };
const $html = (id, html) => { if ($(id)) $(id).innerHTML = html; };
const $hide = id => { if ($(id)) $(id).style.display = 'none'; };
const $show = (id, display = 'block') => { if ($(id)) $(id).style.display = display; };

// ==========================================
// 📦 MÓDULO PRINCIPAL DO APP
// ==========================================
(() => {
    const DEFAULT_CONFIG = {
        WEBHOOKS: { ACOES: "", VENDAS: "", FINANCEIRO: "", LOGS_ACOES: "NAO TEM", LOGS_VENDAS: "NAO TEM" },
        MAT_NAMES: ["Alumínio", "Cobre", "Materiais", "Projeto"],
        MAT_WEIGHTS: [0.25, 0.25, 0.25, 0.25]
    };

    const DEFAULT_CATALOG = {
        'fn_five_seven': { name: "Fn Five Seven (PT)", category: "Pistolas",       price: { min: 55000, max: 65000 },   weight: 1.5,  cost: 10000, recipe: [10, 10, 10, 10] },
        'hk_p7m10':      { name: "HK P7M10 (Fajuta)",  category: "Pistolas",       price: { min: 25000, max: 30000 },   weight: 1.0,  cost: 5000,  recipe: [10, 10, 10, 10] },
        'tec_9':         { name: "Tec-9 (Sub)",        category: "Submetralhadoras", price: { min: 90000, max: 110000 },  weight: 1.75, cost: 30000, recipe: [20, 20, 20, 20] },
        'ak_74':         { name: "Ak-74 (Fuzil)",      category: "Fuzis",          price: { min: 240000, max: 260000 }, weight: 8.0,  cost: 35000, recipe: [25, 25, 25, 25] },
        'mossberg':      { name: "Mossberg 590",       category: "Escopetas",      price: { min: 260000, max: 280000 }, weight: 6.0,  cost: 35000, recipe: [25, 25, 25, 25] }
    };

    let CONFIG = { ...DEFAULT_CONFIG };
    let CATALOG = {};
    let PARTICIPANT_PRESETS = [];
    let ADS_PRESETS = [];

    const ACTIONS_JSON_PATH = "./actions.json?v=1.0";
    const EMBEDDED_ACTIONS_DATA = window.PAINEL_ACTIONS_DATA || window.ZIGOS_ACTIONS_DATA || null;
    const FAVORITES_STORAGE_KEY = "painel_rule_favorites";
    const RECENT_ACTIONS_STORAGE_KEY = "painel_recent_actions";

    window.app = {
        state: {
            participants: new Set(), cart: [], selectedItemId: null,
            globalPriceType: "max", isAdmin: false, actionData: { groups: [], details: {} },
            ruleFavorites: new Set(), selectedRuleAction: "", showAllRules: false, recentActions: [],
            allActionNames: [], selectedActionName: "", showAllActionOptions: false, selectedParticipantValue: "",
            salesHistory: []
        },

        // --- 🚀 CORE & INIT ---
        async init() {
            this.setDefaults();
            this.initTheme();
            this.loadCustomColors();
            this.initLocalPreferences(); 
            this.initRuleFavorites();
            this.initRecentActions();
            this.bindRuleEvents();
            this.registerServiceWorker();
            await this.loadActionData();
            this.startFirebaseSync();
        },

        setDefaults() {
            const now = new Date();
            const dateStr = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now);
            const timeStr = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(now);

            ["acao", "venda", "fin"].forEach(prefix => {
                $set(`${prefix}-data`, dateStr);
                $set(`${prefix}-hora`, timeStr);
            });
        },

        switchTab(tabId, event) {
            document.querySelectorAll(".section").forEach(sec => sec.classList.remove("active"));
            document.querySelectorAll(".nav-btn").forEach(btn => btn.classList.remove("active"));
            
            const nextSection = document.getElementById(tabId);
            if(nextSection) {
                nextSection.classList.add("active");
                nextSection.classList.remove("animate-in");
                void nextSection.offsetWidth; 
                nextSection.classList.add("animate-in");
            }
            if (event) event.currentTarget.classList.add("active");
            
            if (tabId === 'financeiro' && window.fin) window.fin.renderAll();
            if (tabId === 'estatisticas') this.renderAdminStats();
        },

        // --- 🔄 FIREBASE SYNC ---
        startFirebaseSync() {
            db.ref('anuncios').on('value', snap => {
                ADS_PRESETS = snap.exists() ? Object.values(snap.val()) : [];
                this.renderPublicAds();
                if (this.state.isAdmin) this.renderAdminAdsList();
            });

            db.ref('catalogo').on('value', snap => {
                if (snap.exists()) {
                    CATALOG = snap.val();
                    this.renderCatalog();
                    if (this.state.isAdmin) this.renderAdminProductsList();
                } else {
                    db.ref('catalogo').set(DEFAULT_CATALOG);
                }
            });

            db.ref('participantes').on('value', snap => {
                PARTICIPANT_PRESETS = snap.exists() ? snap.val() : [];
                if (this.state.isAdmin) this.renderAdminParticipantsList();
            });

            db.ref('config').on('value', snap => {
                if (!snap.exists()) return;
                const data = snap.val();
                
                if (data.siteName) {
                    this.applySiteName(data.siteName);
                    $set("admin-site-name", data.siteName);
                }
                if (data.webhooks) {
                    CONFIG.WEBHOOKS = { ...CONFIG.WEBHOOKS, ...data.webhooks };
                    $set("admin-webhook-vendas", CONFIG.WEBHOOKS.VENDAS);
                    $set("admin-webhook-acoes", CONFIG.WEBHOOKS.ACOES);
                    $set("admin-webhook-fin", CONFIG.WEBHOOKS.FINANCEIRO);
                }
            });

            db.ref('vendas_registro').on('value', snap => {
                this.state.salesHistory = snap.exists() ? Object.values(snap.val()) : [];
                if (this.state.isAdmin) this.renderAdminStats();
            });
        },

        // --- 🎨 UI & THEME ---
        initTheme() {
            const toggle = $('theme-toggle');
            if (localStorage.getItem("painel_theme") === "light") {
                document.body.classList.add("light-mode");
                if (toggle) {
                    toggle.querySelector(".icon-sun").style.display = "none";
                    toggle.querySelector(".icon-moon").style.display = "inline";
                }
            }

            if (toggle) {
                toggle.addEventListener("click", () => {
                    const isLight = document.body.classList.toggle("light-mode");
                    localStorage.setItem("painel_theme", isLight ? "light" : "dark");
                    toggle.querySelector(".icon-sun").style.display = isLight ? "none" : "inline";
                    toggle.querySelector(".icon-moon").style.display = isLight ? "inline" : "none";
                });
            }
        },

        initLocalPreferences() {
            const savedName = localStorage.getItem("painel_default_user");
            if (savedName) {
                $set("admin-default-user", savedName);
                $set("venda-vendedor", savedName);
            }
        },

        applySiteName(name) {
            document.title = `Painel ${name}`;
            const h1 = document.querySelector("header h1");
            if (h1) h1.innerHTML = name; 
        },

        showToast(msg, type = "success") {
            const toast = document.createElement("div");
            toast.className = `toast ${type}`; 
            toast.innerText = msg;
            $('toast-container').appendChild(toast);
            setTimeout(() => { 
                toast.classList.add("closing"); 
                setTimeout(() => toast.remove(), 250); 
            }, 2750);
        },

        applyStaggerAnimation(container, selector) {
            if (!container) return;
            const items = container.querySelectorAll(selector);
            if (!items.length) return;
            container.classList.add("stagger-list");
            items.forEach((item, i) => item.style.animationDelay = `${Math.min(i * 45, 220)}ms`);
        },

        // --- ⚙️ ADMIN PANEL ---
        toggleAdmin() {
            if (this.state.isAdmin) {
                this.switchTab("admin-panel");
                document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
                $('btn-tab-admin')?.classList.add("active");
                return;
            }

            const senha = prompt("🔒 Digite a senha de acesso ao Painel Admin:");
            if (senha === "789") {
                this.state.isAdmin = true;
                this.showToast("Acesso Admin liberado!", "success");

                $show("btn-tab-financeiro", "inline-block");
                $show("btn-tab-estatisticas", "inline-block");
                $show("btn-tab-admin", "inline-block");

                const todayStr = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
                if (!$val("stat-start")) $set("stat-start", todayStr);
                if (!$val("stat-end")) $set("stat-end", todayStr);
                
                this.switchTab("admin-panel");
                document.querySelectorAll(".nav-btn").forEach(b => { if(b.id !== "btn-tab-admin") b.classList.remove("active") });
                
                this.renderAdminProductsList();
                this.renderAdminParticipantsList();
                this.renderAdminStats();
                this.renderAdminAdsList();
            } else if (senha !== null) {
                this.showToast("Senha incorreta!", "error");
            }
        },

        saveDefaultUser(name) {
            localStorage.setItem("painel_default_user", name);
            $set("venda-vendedor", name);
        },

        saveSiteName(name) { db.ref('config/siteName').set(name.trim() || "Facção"); },
        saveAdminConfig() {
            db.ref('config/webhooks').set({
                VENDAS: $val("admin-webhook-vendas"),
                ACOES: $val("admin-webhook-acoes"),
                FINANCEIRO: $val("admin-webhook-fin")
            });
            this.showToast("Webhooks salvos na nuvem!", "success");
        },

        renderAdminStats() {
            if (!$('admin-stats-list')) return;

            const start = $val("stat-start");
            const end = $val("stat-end");
            let filtered = this.state.salesHistory;

            if (start) filtered = filtered.filter(s => s.dataIso >= start);
            if (end) filtered = filtered.filter(s => s.dataIso <= end);

            if (!filtered.length) {
                $html("admin-stats-list", '<p class="empty-msg" style="padding:10px;">Nenhuma venda registrada neste período.</p>');
                return;
            }

            const stats = {};
            let [totalRev, totalCost] = [0, 0];

            filtered.forEach(sale => {
                (sale.itens || []).forEach(item => {
                    if (!stats[item.name]) stats[item.name] = { qtd: 0, revenue: 0 };
                    stats[item.name].qtd += item.qtd;
                    stats[item.name].revenue += item.total;
                    totalRev += item.total;
                    totalCost += (item.cost * item.qtd) || 0;
                });
            });

            const sorted = Object.entries(stats).sort((a, b) => b[1].qtd - a[1].qtd);
            const lucro = totalRev - totalCost;

            let html = `
                <div style="margin-bottom: 12px; padding: 10px; background: rgba(var(--primary-rgb), 0.1); border-radius: 6px; border: 1px dashed var(--primary); text-align: center;">
                    <strong style="color: var(--primary); font-size: 0.9rem;">Resumo do Período</strong><br>
                    <span style="font-family: monospace; font-size: 0.8rem; color: var(--text-main);">Bruto: R$ ${totalRev.toLocaleString('pt-BR')} | Custo: R$ ${totalCost.toLocaleString('pt-BR')}</span><br>
                    <span style="font-family: monospace; font-size: 0.8rem; color: var(--success); font-weight: bold;">Lucro Líquido: R$ ${lucro.toLocaleString('pt-BR')}</span>
                </div>
            `;

            html += sorted.map(([name, s]) => `
                <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(255,255,255,0.03); padding:8px 12px; border-radius:6px; border:1px solid rgba(255,255,255,0.05);">
                    <div style="min-width:0; flex:1; padding-right:10px;">
                        <b style="font-size:0.85rem; display:block; color:var(--text-main);">${name}</b>
                        <span style="font-size:0.7rem; color:var(--text-muted); font-family:monospace;">Faturamento: R$ ${s.revenue.toLocaleString('pt-BR')}</span>
                    </div>
                    <div style="background:rgba(var(--primary-rgb), 0.2); padding: 4px 8px; border-radius: 4px; border: 1px solid var(--primary); flex-shrink: 0;">
                        <span style="font-size: 0.8rem; font-weight: bold; color: var(--primary);">${s.qtd}x</span>
                    </div>
                </div>
            `).join('');

            $html("admin-stats-list", html);
        },

        // --- 👥 ADMIN - PARTICIPANTES ---
        saveParticipantForm() {
            const id = $val("admin-part-id");
            const nome = $val("admin-part-nome");
            if (!id || !nome) return this.showToast("Preencha passaporte e nome!", "error");

            let list = [...PARTICIPANT_PRESETS];
            const idx = list.findIndex(p => p.passaporte === id);
            idx > -1 ? list[idx].nome = nome : list.push({ passaporte: id, nome });
            
            db.ref('participantes').set(list);
            $set("admin-part-id", ""); 
            $set("admin-part-nome", "");
            this.showToast("Participante salvo na nuvem!", "success");
        },

        deleteParticipant(index) {
            if(!confirm("Remover este participante para todos?")) return;
            let list = [...PARTICIPANT_PRESETS];
            list.splice(index, 1);
            db.ref('participantes').set(list);
            this.showToast("Participante removido.");
        },

        renderAdminParticipantsList() {
            if (!$('admin-participants-list')) return;
            if (!PARTICIPANT_PRESETS.length) {
                $html("admin-participants-list", '<p class="empty-msg" style="padding:10px;">Nenhum participante cadastrado.</p>');
                return;
            }

            $html("admin-participants-list", PARTICIPANT_PRESETS.map((p, i) => `
                <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(255,255,255,0.03); padding:8px 12px; border-radius:6px; border:1px solid rgba(255,255,255,0.05);">
                    <div style="min-width:0; flex:1; padding-right:10px; overflow:hidden;">
                        <b style="font-size:0.85rem; display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${p.nome}">${p.nome}</b>
                        <span style="font-size:0.7rem; color:var(--text-muted); font-family:monospace; display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Passaporte: ${p.passaporte}</span>
                    </div>
                    <button class="btn btn-outline" style="width: auto; flex-shrink:0; padding:4px 12px; font-size:0.75rem; border-color:var(--danger); color:var(--danger);" onclick="app.deleteParticipant(${i})">Remover</button>
                </div>
            `).join(''));
        },

        // --- 📢 ANÚNCIOS ---
        renderPublicAds() {
            if (!$('ads-list-public')) return;
            if (!ADS_PRESETS.length) {
                $html("ads-list-public", '<p class="empty-msg">Nenhum anúncio cadastrado.</p>');
                return;
            }
            
            $html("ads-list-public", ADS_PRESETS.map(ad => `
                <div class="copy-card" onclick="app.copyAdText('${ad.id}')">
                    ${ad.text.replace(/\n/g, '<br>')}
                </div>
            `).join(''));
        },

        copyAdText(id) {
            const ad = ADS_PRESETS.find(a => a.id === id);
            if (!ad) return;
            
            navigator.clipboard.writeText(ad.text).then(() => {
                this.showToast("Texto copiado para a área de transferência!", "success");
            }).catch(() => this.showToast("Erro ao copiar o texto.", "error"));
        },

        renderAdminAdsList() {
            if (!$('admin-ads-list')) return;
            if (!ADS_PRESETS.length) {
                $html("admin-ads-list", '<p class="empty-msg" style="padding:10px;">Nenhum anúncio cadastrado.</p>');
                return;
            }

            $html("admin-ads-list", ADS_PRESETS.map(ad => `
                <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(255,255,255,0.03); padding:8px 12px; border-radius:6px; border:1px solid rgba(255,255,255,0.05);">
                    <div style="min-width:0; flex:1; padding-right:10px; overflow:hidden;">
                        <span style="font-size:0.75rem; color:var(--text-main); display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${ad.text}</span>
                    </div>
                    <button class="btn btn-outline" style="width: auto; flex-shrink:0; padding:4px 12px; font-size:0.75rem; border-color:var(--danger); color:var(--danger);" onclick="app.deleteAd('${ad.id}')">Remover</button>
                </div>
            `).join(''));
        },

        saveAdForm() {
            const text = $val("admin-ad-text");
            if (!text) return this.showToast("Digite o texto do anúncio!", "error");

            const id = "ad_" + Date.now();
            db.ref('anuncios/' + id).set({ id, text });
            
            $set("admin-ad-text", "");
            this.showToast("Anúncio salvo na nuvem!", "success");
        },

        deleteAd(id) {
            if(!confirm("Remover este anúncio para todos os membros?")) return;
            db.ref('anuncios/' + id).remove();
            this.showToast("Anúncio removido.");
        },

        // --- 🔫 ADMIN - CATÁLOGO ---
        renderAdminProductsList() {
            if (!$('admin-products-list')) return;
            if (!CATALOG || !Object.keys(CATALOG).length) {
                $html("admin-products-list", '<p class="empty-msg" style="padding:10px;">Nenhum produto cadastrado.</p>');
                return;
            }

            $html("admin-products-list", Object.entries(CATALOG).map(([id, item]) => `
                <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(255,255,255,0.03); padding:8px 12px; border-radius:6px; border:1px solid rgba(255,255,255,0.05);">
                    <div style="min-width:0; flex:1; padding-right:10px; overflow:hidden;">
                        <b style="font-size:0.85rem; display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${item.name}">${item.name}</b>
                        <span style="font-size:0.7rem; color:var(--text-muted); font-family:monospace;">${item.category} | Min: R$ ${item.price.min.toLocaleString()}</span>
                    </div>
                    <div style="display:flex; gap:5px; flex-shrink:0;">
                        <button class="btn btn-secondary" onclick="app.editProduct('${id}')" style="width: auto; padding:4px 12px; font-size:0.75rem;">Editar</button>
                        <button class="btn btn-outline" onclick="app.deleteProduct('${id}')" style="width: auto; padding:4px 12px; font-size:0.75rem; border-color:var(--danger); color:var(--danger);">Excluir</button>
                    </div>
                </div>
            `).join(''));
        },

        editProduct(id) {
            const item = CATALOG[id];
            if (!item) return;

            $set("prod-id", id);
            $set("prod-nome", item.name);
            $set("prod-categoria", item.category);
            $set("prod-precomin", item.price.min);
            $set("prod-precomax", item.price.max);
            $set("prod-custo", item.cost);
            $set("prod-peso", item.weight);
            
            const r = item.recipe || [0,0,0,0];
            r.forEach((val, i) => $set(`prod-mat${i}`, val));

            const title = $('form-produto-titulo');
            title.innerText = `📝 Editando: ${item.name}`;
            title.style.color = "var(--gold)";
            title.scrollIntoView({ behavior: "smooth" });
        },

        saveProductForm() {
            const nome = $val("prod-nome");
            if (!nome) return this.showToast("Dê um nome para o produto!", "error");

            const id = $val("prod-id") || `custom_${Date.now()}`;
            const newProduct = {
                name: nome, 
                category: $val("prod-categoria"), 
                price: { min: parseInt($val("prod-precomin")) || 0, max: parseInt($val("prod-precomax")) || 0 },
                weight: parseFloat($val("prod-peso")) || 0, 
                cost: parseInt($val("prod-custo")) || 0,
                recipe: [0, 1, 2, 3].map(i => parseInt($val(`prod-mat${i}`)) || 0)
            };

            db.ref(`catalogo/${id}`).set(newProduct);
            this.clearProductForm();
            this.showToast("Produto salvo na nuvem!", "success");
        },

        deleteProduct(id) {
            if (!confirm("Apagar este item para TODOS os membros?")) return;
            db.ref(`catalogo/${id}`).remove();
            this.showToast("Item removido.");
        },

        clearProductForm() {
            ["prod-id", "prod-nome", "prod-precomin", "prod-precomax", "prod-custo", "prod-peso", "prod-mat0", "prod-mat1", "prod-mat2", "prod-mat3"].forEach(f => $set(f, ""));
            const title = $('form-produto-titulo');
            title.innerText = "+ Adicionar Novo Produto";
            title.style.color = "var(--primary)";
        },

        // --- 🖌️ ADMIN - CORES ---
        loadCustomColors() {
            const defs = { '--primary': '#9310cf', '--bg-main': '#0c0c0c', '--bg-card': '#0c101c', '--text-main': '#e8eaf0', '--text-muted': '#6b7a9a', '--success': '#10b981', '--danger': '#f43f5e' };
            let saved = {};
            try { saved = JSON.parse(localStorage.getItem('painel_custom_colors')) || {}; } catch(e) {}

            Object.entries({ ...defs, ...saved }).forEach(([cssVar, hex]) => {
                $set(`color-${cssVar.replace('--', '')}`, hex);
                cssVar === '--primary' ? this.applyColor(hex) : document.documentElement.style.setProperty(cssVar, hex);
            });
        },

        updateCustomColor(cssVar, hex) {
            cssVar === '--primary' ? this.applyColor(hex) : document.documentElement.style.setProperty(cssVar, hex);
            let saved = {};
            try { saved = JSON.parse(localStorage.getItem('painel_custom_colors')) || {}; } catch(e) {}
            saved[cssVar] = hex;
            localStorage.setItem('painel_custom_colors', JSON.stringify(saved));
        },

        resetAllColors() {
            if(!confirm("Redefinir todas as cores para o padrão?")) return;
            localStorage.removeItem('painel_custom_colors');
            this.loadCustomColors();
            this.showToast("Cores redefinidas!", "success");
        },

        applyColor(hex) {
            const root = document.documentElement.style;
            root.setProperty("--primary", hex);
            
            const darken = "#" + hex.replace(/^#/, "").replace(/../g, c => ("0" + Math.min(255, Math.max(0, parseInt(c, 16) - 40)).toString(16)).slice(-2));
            root.setProperty("--primary-dark", darken);

            let clean = hex.replace("#", "");
            if (clean.length === 3) clean = clean.split("").map(c => c + c).join("");

            root.setProperty("--primary-rgb", `${parseInt(clean.substring(0, 2), 16) || 16}, ${parseInt(clean.substring(2, 4), 16) || 107}, ${parseInt(clean.substring(4, 6), 16) || 58}`);
        },

        hardReset() {
            if (confirm("⚠️ TEM CERTEZA? Reseta preferências locais (banco na nuvem é mantido).")) {
                localStorage.clear();
                location.reload();
            }
        },

        // --- 🛒 CATÁLOGO & CARRINHO ---
        renderCatalog() {
            if(!CATALOG) return;
            const cats = ["Pistolas", "Submetralhadoras", "Fuzis", "Escopetas", "Outros"];
            const grouped = {};

            Object.entries(CATALOG).forEach(([id, item]) => {
                const c = item.category || "Outros";
                if (!grouped[c]) grouped[c] = [];
                grouped[c].push({ ...item, id });
            });

            let html = "";
            cats.forEach(c => {
                if (!grouped[c]) return;
                html += `<div class="catalog-category-title collapsed" onclick="app.toggleCategory(this)">${c}</div><div class="grid-list-small hidden">`;
                grouped[c].forEach(item => {
                    html += `
                        <div class="catalog-item" data-id="${item.id}" onclick="app.selectItem('${item.id}')">
                            <div class="cat-name">${item.name}</div>
                            <div class="cat-prices">
                                <span class="price-tag min">R$ ${item.price.min / 1000}k</span> <span class="price-separator">|</span> <span class="price-tag max">R$ ${item.price.max / 1000}k</span>
                            </div>
                        </div>`;
                });
                html += "</div>";
            });

            $html("sales-catalog", html);
            this.applyStaggerAnimation($('sales-catalog'), ".catalog-item");
        },

        toggleCategory(el) {
            el.classList.toggle("collapsed");
            const content = el.nextElementSibling;
            if (content) content.classList.toggle("hidden");
        },

        selectItem(id) {
            this.state.selectedItemId = id;
            document.querySelectorAll(".catalog-item").forEach(el => el.classList.remove("selected"));
            document.querySelector(`.catalog-item[data-id="${id}"]`)?.classList.add("selected");
            
            $('price-controls')?.classList.remove("hidden-controls");
            $hide("select-msg");
            $set("venda-preco", CATALOG[id].price[this.state.globalPriceType]);
            $set("venda-qtd", 1);
        },

        updateGlobalPriceType(type) {
            this.state.globalPriceType = type;
            if (this.state.selectedItemId) $set("venda-preco", CATALOG[this.state.selectedItemId].price[type]);

            if (this.state.cart.length > 0) {
                this.state.cart.forEach(item => {
                    item.price = CATALOG[item.id].price[type];
                    item.total = item.price * item.qtd;
                });
                this.renderCart();
                if (!$('cart-production-area').classList.contains("hidden")) this.calculateCartProduction();
                this.showToast(`Preços: ${type === "min" ? "Parceria" : "Pista"}`);
            }
        },

        validateInput(el) { el.value = Math.max(1, parseInt(el.value) || 1); },
        adjustSalesQtd(delta) { $set("venda-qtd", Math.max(1, (parseInt($val("venda-qtd")) || 1) + delta)); },

        addToCart() {
            const id = this.state.selectedItemId;
            if (!id) return this.showToast("Selecione uma arma", "error");

            const price = parseFloat($val("venda-preco")) || 0;
            const qtd = parseInt($val("venda-qtd")) || 1;
            if (price <= 0) return this.showToast("Preço inválido", "error");

            const item = CATALOG[id];
            this.state.cart.push({ id, name: item.name, price, qtd, total: price * qtd, weight: item.weight, cost: item.cost, recipe: item.recipe });

            this.renderCart();
            this.showToast("Item adicionado!");
            $('cart-production-area')?.classList.add("hidden");
        },

        adjustCartQtd(idx, delta) {
            const item = this.state.cart[idx];
            if (!item || item.qtd + delta < 1) return;
            item.qtd += delta; item.total = item.price * item.qtd;
            this.renderCart();
            if (!$('cart-production-area').classList.contains("hidden")) this.calculateCartProduction();
        },

        removeFromCart(idx) { this.state.cart.splice(idx, 1); this.renderCart(); $('cart-production-area')?.classList.add("hidden"); },
        clearCart() { this.state.cart = []; this.renderCart(); $('cart-production-area')?.classList.add("hidden"); },

        renderCart() {
            if (this.state.cart.length === 0) {
                $html("cart-items", '<p class="empty-msg">Carrinho vazio</p>');
                $html("cart-summary-area", "");
                return;
            }

            let [html, grandTotal, totalCost] = ["", 0, 0];

            this.state.cart.forEach((item, idx) => {
                grandTotal += item.total; totalCost += item.cost * item.qtd;
                html += `
                    <div class="cart-item">
                        <div class="cart-item-title">${item.name} <span class="badge-count-small">x${item.qtd}</span></div>
                        <div class="cart-controls-row">
                            <div class="qty-selector-sm">
                                <button class="btn-qty-sm" onclick="app.adjustCartQtd(${idx}, -1)">-</button>
                                <span class="qty-display-sm">${item.qtd}</span>
                                <button class="btn-qty-sm" onclick="app.adjustCartQtd(${idx}, 1)">+</button>
                            </div>
                            <div class="cart-item-price">R$ ${item.total.toLocaleString("pt-BR")}</div>
                        </div>
                        <div class="btn-remove-item" onclick="app.removeFromCart(${idx})">&times;</div>
                    </div>`;
            });

            const lucroLiq = grandTotal - totalCost;
            $html("cart-items", html);
            
            $html("cart-summary-area", `
                <div class="cart-summary-box">
                    <div class="summary-total">Total: R$ ${grandTotal.toLocaleString("pt-BR")}</div>
                    <div class="summary-seller">Vendedor (50%): R$ ${(lucroLiq * 0.5).toLocaleString("pt-BR")}</div>
                    <div class="summary-faction">Caixa (50%): R$ ${(lucroLiq * 0.5).toLocaleString("pt-BR")}</div>
                    <div style="color: var(--text-dim); font-size: 0.82rem; margin-top: 8px;">Custo prod: R$ ${totalCost.toLocaleString("pt-BR")}</div>
                </div>`);
        },

        calculateCartProduction() {
            if (!this.state.cart.length) return this.showToast("Carrinho vazio!", "error");

            const mats = [0, 0, 0, 0];
            let [matWt, prodWt, detHtml] = [0, 0, ""];

            this.state.cart.forEach(item => {
                prodWt += item.weight * item.qtd;
                if (!item.recipe) return;

                let itemMats = "";
                item.recipe.forEach((qtd, i) => {
                    const t = qtd * item.qtd;
                    mats[i] += t;
                    matWt += t * CONFIG.MAT_WEIGHTS[i];
                    if (t > 0) itemMats += `<div class="mat-item-tiny"><span>${CONFIG.MAT_NAMES[i]}:</span> <b>${t}</b></div>`;
                });
                detHtml += `<div class="detail-card-small"><div class="detail-header-small"><span class="detail-name">${item.name}</span><span class="badge-count-small">x${item.qtd}</span></div><div class="mats-grid-small">${itemMats}</div></div>`;
            });

            let matsHtml = mats.map((t, i) => i !== 3 && t > 0 ? `<div class="mat-tag-pill"><span>${CONFIG.MAT_NAMES[i]}:</span> <b>${t}</b></div>` : "").join("");
            if (mats[3] > 0) matsHtml += `<div class="mat-tag-pill project-tag"><span>Projeto:</span> <b>${mats[3]}</b></div>`;

            $html("mats-list-display", matsHtml);
            $html("sales-production-details", detHtml);
            if ($('total-mat-weight-display')) $('total-mat-weight-display').innerText = `${matWt.toFixed(2).replace(".", ",")} kg`;
            if ($('total-prod-weight-display')) $('total-prod-weight-display').innerText = `${prodWt.toFixed(2).replace(".", ",")} kg`;

            const area = $('cart-production-area');
            area.classList.remove("hidden");
            area.scrollIntoView({ behavior: "smooth" });
        },

        closeProduction() { $('cart-production-area')?.classList.add("hidden"); },

        // --- 📡 WEBHOOKS & ENVIOS ---
        sendWebhook(url, payload) {
            if (!url) return;
            fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }).catch(console.error);
        },

        sendSaleWebhook() {
            const [vend, fac, dt, hr] = [$val("venda-vendedor"), $val("venda-faccao"), $val("venda-data"), $val("venda-hora")];
            if (!vend || !fac || !dt || !hr) return this.showToast("Preencha todos os campos!", "error");
            if (!this.state.cart.length) return this.showToast("Carrinho vazio!", "error");

            const [totVenda, custoTot] = this.state.cart.reduce(([v, c], item) => [v + item.total, c + (item.cost * item.qtd)], [0,0]);
            const lucroLiq = totVenda - custoTot;
            const itensFmt = this.state.cart.map(i => `- ${i.name} | ${i.qtd}x | R$ ${i.total.toLocaleString("pt-BR")}`).join("\n");
            const color = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--primary").trim().replace("#", ""), 16) || 1076026;
            const dtFmt = this.formatDate(dt);

            const record = { timestamp: Date.now(), dataIso: dt, vendedor: vend, faccao: fac, itens: this.state.cart.map(i => ({ id: i.id, name: i.name, qtd: i.qtd, total: i.total, cost: i.cost })) };
            db.ref(`vendas_registro/${record.timestamp}`).set(record);

            this.sendWebhook(CONFIG.WEBHOOKS.VENDAS, {
                username: "Sistema",
                embeds: [{
                    title: "Venda Registrada", color,
                    fields: [
                        { name: "Responsável", value: vend, inline: true }, { name: "Comprador", value: fac, inline: true },
                        { name: "Itens", value: itensFmt, inline: false },
                        { name: "Total Venda", value: `R$ ${totVenda.toLocaleString("pt-BR")}`, inline: true },
                        { name: "Custo Produção", value: `R$ ${custoTot.toLocaleString("pt-BR")}`, inline: true },
                        { name: "Vendedor (50%)", value: `R$ ${(lucroLiq * 0.5).toLocaleString("pt-BR")}`, inline: true },
                        { name: "Caixa (50%)", value: `**R$ ${(lucroLiq * 0.5).toLocaleString("pt-BR")}**`, inline: true }
                    ],
                    footer: { text: `Data: ${dtFmt} as ${hr}` }
                }]
            });

            if (CONFIG.WEBHOOKS.LOGS_VENDAS && CONFIG.WEBHOOKS.LOGS_VENDAS !== "NAO TEM") {
                this.sendWebhook(CONFIG.WEBHOOKS.LOGS_VENDAS, { username: "Log", embeds: [{ color, description: `**Comprador:** ${fac}\n**Produtos:**\n${itensFmt}\n**Data:** ${dtFmt} as ${hr}` }] });
            }

            this.showToast("Venda registrada!");
            this.clearCart();
        },

        sendActionWebhook() {
            const [tipo, dt, hr] = [this.state.selectedActionName, $val("acao-data"), $val("acao-hora")];
            const res = document.querySelector('input[name="resultado"]:checked')?.value;

            if (!tipo || !dt || !hr || !res) return this.showToast("Preencha todos os dados!", "error");
            if (!this.state.participants.size) return this.showToast("Adicione participantes!", "error");

            const dtFmt = this.formatDate(dt);
            const color = res === "Vitória" ? 3066993 : 15158332;

            this.sendWebhook(CONFIG.WEBHOOKS.ACOES, {
                username: "Sistema",
                embeds: [{
                    title: `Registro de Ação: ${tipo}`, color,
                    fields: [
                        { name: "Resultado", value: `**${res.toUpperCase()}**`, inline: true }, { name: "Motivo", value: "Ação Blipada", inline: true },
                        { name: "Data/Hora", value: `${dtFmt} às ${hr}`, inline: false },
                        { name: "Participantes", value: `- ${Array.from(this.state.participants).join("\n- ")}` }
                    ]
                }]
            });

            if (CONFIG.WEBHOOKS.LOGS_ACOES && CONFIG.WEBHOOKS.LOGS_ACOES !== "NAO TEM") {
                this.sendWebhook(CONFIG.WEBHOOKS.LOGS_ACOES, { username: "Log", embeds: [{ color, description: `**Ação:** ${tipo}\n**Data:** ${dtFmt}\n**Hora:** ${hr}\n**Resultado:** ${res}` }] });
            }

            this.showToast("Ação registrada!");
            this.state.participants.clear(); this.renderParticipants(); this.pushRecentAction(tipo);
        },

        // --- 📝 ACTIONS & REGRAS ---
        async loadActionData() {
            if (EMBEDDED_ACTIONS_DATA?.details) {
                this.state.actionData = { groups: EMBEDDED_ACTIONS_DATA.groups || [], details: EMBEDDED_ACTIONS_DATA.details };
                this.state.allActionNames = Object.keys(this.state.actionData.details);
                this.renderActionSelectOptions(); this.renderActionPicker(); this.renderParticipantSuggestions(); this.renderSellerSuggestions(); this.renderRulesExplorer();
                return;
            }
            try {
                const res = await fetch(ACTIONS_JSON_PATH, { cache: "no-store" });
                if (!res.ok) throw new Error("Falha");
                const data = await res.json();
                this.state.actionData = { groups: data.groups || [], details: data.details || {} };
                this.state.allActionNames = Object.keys(this.state.actionData.details);
                this.renderActionSelectOptions(); this.renderActionPicker(); this.renderParticipantSuggestions(); this.renderSellerSuggestions(); this.renderRulesExplorer();
            } catch (e) { console.error(e); }
        },

        bindRuleEvents() {
            $('regras-search')?.addEventListener("input", e => this.renderRulesExplorer(e.target.value));
            $('acao-search')?.addEventListener("input", e => this.renderActionPicker(e.target.value));
            $('novo-participante')?.addEventListener("input", e => this.renderParticipantSuggestions(e.target.value));
            $('venda-vendedor')?.addEventListener("input", e => this.renderSellerSuggestions(e.target.value));
            $('regras-acao-tipo')?.addEventListener("change", () => this.checkAcaoTipo());
        },
        
        initRuleFavorites() { this.state.ruleFavorites = new Set(JSON.parse(localStorage.getItem(FAVORITES_STORAGE_KEY) || '[]')); },
        initRecentActions() { this.state.recentActions = JSON.parse(localStorage.getItem(RECENT_ACTIONS_STORAGE_KEY) || '[]'); },
        registerServiceWorker() { if ("serviceWorker" in navigator && window.isSecureContext) window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js").catch(()=>{})); },
        normalizeText(text = "") { return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); },
        getAllActionNames() { return this.state.allActionNames; },
        formatDate(d) { if (!d) return ''; const [y, m, day] = d.split('-'); return `${day}/${m}/${y}`; },

        renderActionSelectOptions() {
            const renderGroup = group => {
                const opt = document.createElement("optgroup"); opt.label = group.label;
                (group.actions || []).forEach(a => { const o = document.createElement("option"); o.value = a; o.textContent = a; opt.appendChild(o); });
                return opt;
            };
            if ($('acao-tipo')) { $html('acao-tipo', '<option value="" disabled selected>Selecione a ação...</option>'); this.state.actionData.groups.forEach(g => $('acao-tipo').appendChild(renderGroup(g))); }
            if ($('regras-acao-tipo')) { $html('regras-acao-tipo', '<option value="" disabled selected>Escolha uma ação...</option>'); this.state.actionData.groups.forEach(g => $('regras-acao-tipo').appendChild(renderGroup(g))); }
        },

        renderActionPicker(filter = "") {
            if (!$('acao-action-list')) return;
            const fNorm = this.normalizeText(filter.trim());
            const all = this.getAllActionNames();
            const showAll = this.state.showAllActionOptions || !!fNorm;
            const filtered = fNorm ? all.filter(n => this.normalizeText(n).includes(fNorm)) : (showAll ? all : []);

            let html = filtered.map(name => {
                const sub = this.state.actionData.details[name]?.cartao || "Selecionar ação";
                return `<button class="rule-action-card${this.state.selectedActionName === name ? " active" : ""}" type="button" onclick="app.selectActionForRegister('${this.escapeForSingleQuote(name)}')"><div class="rule-action-card-main"><strong>${name}</strong><span>${sub}</span></div></button>`;
            }).join("");

            if (fNorm && !all.some(n => this.normalizeText(n) === fNorm)) {
                html += `<button class="rule-action-card" type="button" onclick="app.selectManualAction('${this.escapeForSingleQuote(filter.trim())}')"><div class="rule-action-card-main"><strong>${filter.trim()}</strong><span>Adicionar manual</span></div></button>`;
            }

            $html("acao-action-list", html);
            if ($('acao-helper')) $('acao-helper').style.display = showAll ? "none" : "block";
            if ($('acao-show-all')) $('acao-show-all').textContent = this.state.showAllActionOptions ? "Ocultar lista" : "Mostrar todas";
            if ($('acao-empty')) $('acao-empty').style.display = showAll && !filtered.length ? "block" : "none";
            if ($('acao-selected-display')) $('acao-selected-display').textContent = this.state.selectedActionName || "Nenhuma selecionada.";
            this.applyStaggerAnimation($('acao-action-list'), ".rule-action-card");
        },

        renderRulesExplorer(filter = "") {
            if (!$('regras-action-list')) return;
            const fNorm = this.normalizeText(filter.trim());
            const all = this.getAllActionNames();
            const showAll = this.state.showAllRules || !!fNorm;
            const filtered = fNorm ? all.filter(n => this.normalizeText(n).includes(fNorm)) : (showAll ? all : []);
            
            const favs = [...this.state.ruleFavorites].filter(n => all.includes(n));
            const recs = this.state.recentActions.filter(n => all.includes(n));

            $html("regras-favorites", favs.length ? favs.map(n => `<button class="favorite-chip${this.state.selectedRuleAction === n ? " active" : ""}" type="button" onclick="app.selectRuleAction('${this.escapeForSingleQuote(n)}')"><span>★</span>${n}</button>`).join("") : '<p class="rules-empty-favorites">Nenhum favorito salvo.</p>');
            $html("regras-recent", recs.length ? recs.map(n => `<button class="favorite-chip${this.state.selectedRuleAction === n ? " active" : ""}" type="button" onclick="app.selectRuleAction('${this.escapeForSingleQuote(n)}')"><span>★</span>${n}</button>`).join("") : '<p class="rules-empty-favorites">Nenhuma consulta recente.</p>');

            $html("regras-action-list", filtered.map(name => {
                const sub = this.state.actionData.details[name]?.cartao || "Consultar regras";
                return `<button class="rule-action-card${this.state.selectedRuleAction === name ? " active" : ""}" type="button" onclick="app.selectRuleAction('${this.escapeForSingleQuote(name)}')"><div class="rule-action-card-main"><strong>${name}</strong><span>${sub}</span></div><span class="rule-favorite-toggle${this.state.ruleFavorites.has(name) ? " active" : ""}" onclick="app.toggleFavoriteAction('${this.escapeForSingleQuote(name)}', event)">★</span></button>`;
            }).join(""));

            if ($('regras-helper')) $('regras-helper').style.display = showAll ? "none" : "block";
            if ($('regras-show-all')) $('regras-show-all').textContent = this.state.showAllRules ? "Ocultar lista" : "Mostrar todas";
            if ($('regras-empty')) $('regras-empty').style.display = showAll && !filtered.length ? "block" : "none";
            this.applyStaggerAnimation($('regras-action-list'), ".rule-action-card");
        },

        escapeForSingleQuote(text) { return String(text).replace(/\\/g, "\\\\").replace(/'/g, "\\'"); },

        selectRuleAction(name) {
            this.state.selectedRuleAction = name;
            this.pushRecentAction(name);
            $set("regras-acao-tipo", name);
            this.renderActionRules(name, "acao-info-regras");
            this.renderRulesExplorer($val("regras-search"));
        },

        selectActionForRegister(name) {
            this.state.selectedActionName = name;
            $set("acao-tipo", name); $set("acao-search", name);
            this.renderActionPicker($val("acao-search"));
        },

        selectManualAction(name) {
            if (!name.trim()) return;
            this.state.selectedActionName = name.trim();
            $set("acao-tipo", ""); $set("acao-search", name.trim());
            this.renderActionPicker(name.trim());
        },

        toggleFavoriteAction(name, e) {
            if (e) { e.preventDefault(); e.stopPropagation(); }
            this.state.ruleFavorites.has(name) ? (this.state.ruleFavorites.delete(name), this.showToast("Removido dos favoritos.")) : (this.state.ruleFavorites.add(name), this.showToast("Adicionado aos favoritos!"));
            localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify([...this.state.ruleFavorites]));
            this.renderRulesExplorer($val("regras-search"));
        },

        toggleShowAllRules() { this.state.showAllRules = !this.state.showAllRules; this.renderRulesExplorer($val("regras-search")); },
        toggleShowAllActions() { this.state.showAllActionOptions = !this.state.showAllActionOptions; this.renderActionPicker($val("acao-search")); },

        pushRecentAction(name) {
            if (!name) return;
            this.state.recentActions = [name, ...this.state.recentActions.filter(n => n !== name)].slice(0, 8);
            localStorage.setItem(RECENT_ACTIONS_STORAGE_KEY, JSON.stringify(this.state.recentActions));
        },

        renderActionRules(name, containerId) {
            if (!$(containerId)) return;
            if (!name || name === "Outro") { $(containerId).classList.add("hidden"); $(containerId).innerHTML = ""; return; }

            const d = this.state.actionData.details[name] || { bandidos: "-", policia: "-", refens: "-", armamento: "-", perimetro: "Sem registro.", extras: "Consulte o Discord." };
            const fav = this.state.ruleFavorites.has(name);

            $(containerId).innerHTML = `
                <div class="rules-title-row">
                    <div><p class="rule-section-kicker">Ação selecionada</p><h3 class="rules-action-title">${name}</h3></div>
                    <button class="btn-favorite-rule${fav ? " active" : ""}" type="button" onclick="app.toggleFavoriteAction('${this.escapeForSingleQuote(name)}', event)"><span>★</span>${fav ? "Remover" : "Salvar"}</button>
                </div>
                ${d.cartao ? `<div style="margin-bottom: 15px; text-align: center;"><span style="display: inline-block; padding: 8px 16px; border-radius: 4px; font-weight: bold; font-size: 14px; text-transform: uppercase; background-color: ${d.bgCartao}; color: ${d.textCartao}; border: 2px solid #ffffff;">${d.cartao}</span></div>` : ""}
                <div class="rules-details-grid">
                    <div class="rule-box"><span class="rule-title">Bandidos</span><span class="rule-val">${d.bandidos}</span></div>
                    <div class="rule-box"><span class="rule-title">Polícia</span><span class="rule-val">${d.policia}</span></div>
                    <div class="rule-box"><span class="rule-title">Reféns</span><span class="rule-val">${d.refens}</span></div>
                    <div class="rule-box"><span class="rule-title">Armamento</span><span class="rule-val">${d.armamento}</span></div>
                </div>
                <div class="rule-full-box mt-10"><span class="rule-title">Perímetro e posições</span><p class="rule-text">${d.perimetro}</p></div>
                <div class="rule-full-box mt-10"><span class="rule-title">Regras extras</span><p class="rule-text">${d.extras}</p></div>
            `;
            $(containerId).classList.remove("hidden");
        },

        checkAcaoTipo() { const v = $val("acao-tipo"); if (v) this.selectActionForRegister(v); },

        getParticipantLabel(p) { return `${p.passaporte} - ${p.nome}`; },

        findParticipantMatches(filter = "") {
            const q = this.normalizeText(filter.trim());
            return !q ? [] : (PARTICIPANT_PRESETS || []).filter(p => p.passaporte.includes(filter.trim()) || this.normalizeText(p.nome).includes(q) || this.normalizeText(this.getParticipantLabel(p)).includes(q)).slice(0, 8);
        },

        renderParticipantSuggestions(f = "") {
            if (!$('participant-action-list')) return;
            const matches = this.findParticipantMatches(f);
            
            let html = matches.map(p => `<button class="participant-card${this.state.selectedParticipantValue === this.getParticipantLabel(p) ? " active" : ""}" type="button" onclick="app.selectParticipant('${this.escapeForSingleQuote(this.getParticipantLabel(p))}')"><div class="participant-card-main"><strong>${p.nome}</strong><span>Passaporte ${p.passaporte}</span></div><span class="participant-card-tag">Add</span></button>`).join("");
            
            if (f.trim() && !matches.some(p => p.passaporte === f.trim() || this.normalizeText(p.nome) === this.normalizeText(f.trim()))) {
                html += `<button class="participant-card" type="button" onclick="app.selectParticipant('${this.escapeForSingleQuote(f.trim())}', true)"><div class="participant-card-main"><strong>${f.trim()}</strong><span>Adicionar manualmente</span></div><span class="participant-card-tag">Manual</span></button>`;
            }

            $html("participant-action-list", html);
            if ($('participant-empty')) $('participant-empty').style.display = matches.length || !f.trim() ? "none" : "block";
            this.applyStaggerAnimation($('participant-action-list'), ".participant-card");
        },

        renderSellerSuggestions(f = "") {
            if (!$('seller-action-list')) return;
            const matches = this.findParticipantMatches(f);
            $html("seller-action-list", matches.map(p => `<button class="participant-card${$val("venda-vendedor") === this.getParticipantLabel(p) ? " active" : ""}" type="button" onclick="app.selectSeller('${this.escapeForSingleQuote(this.getParticipantLabel(p))}')"><div class="participant-card-main"><strong>${p.nome}</strong><span>Passaporte ${p.passaporte}</span></div><span class="participant-card-tag">Usar</span></button>`).join(""));
            if ($('seller-empty')) $('seller-empty').style.display = matches.length || !f.trim() ? "none" : "block";
            this.applyStaggerAnimation($('seller-action-list'), ".participant-card");
        },

        selectSeller(v) {
            $set("venda-vendedor", v.trim());
            $html("seller-action-list", ""); $hide("seller-empty");
        },

        selectParticipant(v, isManual = false) {
            if (!v.trim()) return;
            this.state.selectedParticipantValue = v.trim();
            $set("novo-participante", v.trim());
            this.addParticipant(v.trim());
        },

        addParticipant(forcedValue = "") {
            const raw = forcedValue || $val("novo-participante");
            if (!raw) return;

            const match = (PARTICIPANT_PRESETS || []).find(p => p.passaporte === raw || this.normalizeText(p.nome) === this.normalizeText(raw) || this.normalizeText(this.getParticipantLabel(p)) === this.normalizeText(raw));
            const finalVal = match ? this.getParticipantLabel(match) : raw;
            
            if (!this.state.participants.has(finalVal)) {
                this.state.participants.add(finalVal);
                this.renderParticipants();
            }
            $set("novo-participante", ""); this.state.selectedParticipantValue = "";
            $html("participant-action-list", ""); $hide("participant-empty");
        },

        removeParticipant(val) { this.state.participants.delete(val); this.renderParticipants(); },
        renderParticipants() {
            $html("lista-participantes", Array.from(this.state.participants).map(p => `<div class="chip">${p} <span onclick="app.removeParticipant('${this.escapeForSingleQuote(p)}')">&times;</span></div>`).join(""));
            this.applyStaggerAnimation($('lista-participantes'), ".chip");
        },
        handleEnterParticipant(e) { if (e.key === "Enter") this.addParticipant(); }
    };

    document.addEventListener("DOMContentLoaded", () => window.app.init());
})();

// ==========================================
// 💰 MÓDULO FINANCEIRO
// ==========================================
(() => {
    const fin = window.fin = {
        tipo: 'entrada',
        listaCache: [], 
        webhookConfig: '',

        init() {
            $set('fin-data', new Date().toISOString().split('T')[0]);
            
            db.ref('financeiro').on('value', snap => {
                this.listaCache = snap.exists() ? Object.values(snap.val()).sort((a, b) => b.id - a.id) : [];
                this.renderAll();
            });

            db.ref('config/webhooks/FINANCEIRO').on('value', snap => {
                if(snap.exists()) this.webhookConfig = snap.val();
            });
        },

        setTipo(t) { this.tipo = t; },
        fmtMoney(v) { return `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 0 })}`; },
        fmtDate(d) { return d ? d.split('-').reverse().join('/') : ''; },

        addTransacao() {
            const desc = $val('fin-descricao');
            const valor = parseFloat($val('fin-valor'));
            const data = $val('fin-data');
            
            if (!desc) return window.app?.showToast('Preencha a descrição!', 'error');
            if (!valor || valor <= 0) return window.app?.showToast('Informe um valor válido!', 'error');
            if (!data) return window.app?.showToast('Informe a data!', 'error');

            const tx = {
                id: Date.now(), tipo: this.tipo, desc, valor, data,
                cat: $val('fin-categoria'), resp: $val('fin-responsavel') || 'N/A', obs: $val('fin-obs'),
                createdAt: new Date().toISOString()
            };

            db.ref(`financeiro/${tx.id}`).set(tx);
            this.sendDiscord(tx);
            this.clearForm();
            window.app?.showToast('Transação registrada!');
        },

        clearForm() { ["fin-descricao", "fin-valor", "fin-obs", "fin-responsavel"].forEach(id => $set(id, "")); },
        clearAll() { if (confirm('ATENÇÃO: Limpar TODO o histórico para todos?')) { db.ref('financeiro').remove(); window.app?.showToast('Histórico limpo!'); } },
        deleteTransacao(id) { db.ref(`financeiro/${id}`).remove(); },

        renderSummary() {
            const [entradas, saidas] = this.listaCache.reduce(([e, s], t) => t.tipo === 'entrada' ? [e + t.valor, s] : [e, s + t.valor], [0, 0]);
            const saldo = entradas - saidas;

            if($('fin-total-entrada')) $('fin-total-entrada').textContent = this.fmtMoney(entradas);
            if($('fin-total-saida')) $('fin-total-saida').textContent = this.fmtMoney(saidas);
            if($('fin-saldo')) {
                $('fin-saldo').textContent = this.fmtMoney(saldo);
                $('fin-saldo').style.color = saldo >= 0 ? 'var(--success)' : 'var(--danger)';
            }
        },

        renderHistorico() {
            if (!$('fin-historico-list')) return;
            const filterType = $val('fin-filtro-tipo') || 'todos';
            const search = $val('fin-search').toLowerCase();

            const filtered = this.listaCache.filter(t => 
                (filterType === 'todos' || t.tipo === filterType) &&
                (!search || t.desc.toLowerCase().includes(search) || t.cat.toLowerCase().includes(search) || t.resp.toLowerCase().includes(search))
            );

            $html('fin-historico-list', filtered.length ? filtered.map(t => `
                <div class="fin-transaction-item ${t.tipo}">
                    <div class="fin-tx-icon">${t.tipo === 'entrada' ? '▲' : '▼'}</div>
                    <div class="fin-tx-body">
                        <div class="fin-tx-desc">${t.desc}</div>
                        <div class="fin-tx-meta">${this.fmtDate(t.data)} · ${t.resp}${t.obs ? ' · ' + t.obs : ''}</div>
                    </div>
                    <div class="fin-tx-right">
                        <div class="fin-tx-valor">${t.tipo === 'entrada' ? '+' : '-'} ${this.fmtMoney(t.valor)}</div>
                        <div class="fin-tx-cat">${t.cat}</div>
                    </div>
                    <button class="fin-tx-delete" onclick="fin.deleteTransacao(${t.id})" title="Remover">✕</button>
                </div>
            `).join('') : '<p class="empty-msg">Nenhuma transação encontrada.</p>');
        },

        renderAll() { this.renderSummary(); this.renderHistorico(); },

        sendDiscord(tx) {
            if (!this.webhookConfig) return;
            const [entradas, saidas] = this.listaCache.reduce(([e, s], t) => t.tipo === 'entrada' ? [e + t.valor, s] : [e, s + t.valor], [0, 0]);
            const saldoAtual = (entradas - saidas) + (tx.tipo === 'entrada' ? tx.valor : -tx.valor);

            fetch(this.webhookConfig, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    username: 'Sistema Financeiro',
                    embeds: [{
                        title: `${tx.tipo === 'entrada' ? '▲ Entrada' : '▼ Saída'} Registrada`,
                        color: tx.tipo === 'entrada' ? 3066993 : 15158332,
                        fields: [
                            { name: 'Descrição', value: tx.desc, inline: false },
                            { name: 'Valor', value: `**R$ ${tx.valor.toLocaleString('pt-BR')}**`, inline: true },
                            { name: 'Categoria', value: tx.cat, inline: true },
                            { name: 'Responsável', value: tx.resp, inline: true },
                            { name: 'Data', value: this.fmtDate(tx.data), inline: true },
                            { name: 'Saldo Atual', value: `R$ ${saldoAtual.toLocaleString('pt-BR')}`, inline: true },
                            ...(tx.obs ? [{ name: 'Observação', value: tx.obs, inline: false }] : [])
                        ],
                        footer: { text: 'Painel · Gestão Financeira' }
                    }]
                })
            }).catch(() => {});
        }
    };

    document.addEventListener('DOMContentLoaded', () => fin.init());
})();