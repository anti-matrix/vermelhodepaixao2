// Configuration
const vp_width = window.innerWidth;
const addElement = (f, c) => { f.appendChild(c); };
const ErrorMsgs = {
    search_noresult: 'Sua pesquisa não trouxe resultados.',
    error404: 'Artigo não encontrado. O link pode estar incorreto ou o artigo foi removido.'
};
const quemSomos = {
    title: 'Quem Somos',
    content: '' +
        '<p class="lead">' +
        '  O <strong>Vermelho de Paixão X</strong> é, antes de tudo, uma homenagem ao saudoso blog ' +
        '  <a class="link-danger link-offset-2 link-underline link-underline-opacity-0 link-underline-opacity-75-hover" href="https://vermelhodepaixao.com.br" target="_blank" rel="noopener noreferrer">Vermelho de Paixão</a>. ' +
        '  Ficamos muito tristes com a descontinuação do site e criamos esta aplicação para manter vivo o legado de um dos maiores registros da história do <strong>América Futebol Clube</strong>.' +
        '</p>' +
        '<h5 class="mt-4">Nossa missão</h5>' +
        '<p>' +
        '  Arquivar, indexar e preservar tudo o que diz respeito ao América FC, começando pelo acervo completo do antigo blog <em>Vermelho de Paixão</em>. ' +
        '  Aqui, torcedores e pesquisadores podem explorar notícias, relembrar momentos e acompanhar novos conteúdos gerados com IA, sempre no estilo e na voz do blog original.' +
        '</p>' +
        '<p>' +
        '  Nosso objetivo é que nenhuma dessas memórias se perca — e que elas fiquem cada vez mais fáceis de consultar, citar e redescobrir.' +
        '</p>' +
        '<h5 class="mt-4">API para desenvolvedores <span class="badge bg-danger">em andamento</span></h5>' +
        '<p>' +
        '  Estamos construindo uma camada de API sobre o acervo para que desenvolvedores, pesquisadores e projetos parceiros possam consultar as matérias de forma programática. ' +
        '  Alguns endpoints já estão disponíveis:' +
        '</p>' +
        '<ul class="list-group list-group-flush mb-3">' +
        '  <li class="list-group-item"><code>GET /api/archive</code> — <span class="text-success">público</span>. Busca artigos por <code>id</code>, texto (<code>q</code>) ou paginação (<code>after</code>/<code>limit</code>), consultando o banco Postgres.</li>' +
        '  <li class="list-group-item"><code>GET /api/corpus</code> — <span class="text-success">público</span>. Retorna uma amostra de 500 artigos + estilometria do acervo, usada pelo gerador de textos.</li>' +
        '  <li class="list-group-item"><code>GET /api/articles</code> — <span class="text-warning">chave de desenvolvedor</span>. Acesso estruturado por id, múltiplos ids, campos e busca. Requer uma das chaves <code>VPX_DEVTOOLS_KEYS</code>.</li>' +
        '  <li class="list-group-item"><code>POST /api/generate-text</code> e <code>POST /api/generate-image</code> — camada de IA que gera novos artigos e imagens no estilo do blog.</li>' +
        '</ul>' +
        '<p>' +
        '  Também estamos estudando o uso das chaves de API por usuário (já emitidas pelo sistema de contas) como mecanismo futuro de acesso para devs.' +
        '</p>' +
        '<div class="alert alert-light border-danger text-danger mt-4" role="alert">' +
        '  <strong>Em breve:</strong> uma nova aba <strong>"Para devs"</strong> no menu de navegação reunindo documentação, exemplos e ferramentas para quem quiser integrar o acervo do Vermelho de Paixão X em seus próprios projetos.' +
        '</div>' +
        '<p class="mt-4 mb-0"><strong>A.F.C O.H.S</strong></p>',
    author: 'Equipe VdPX'
};


// Get ID from URL
const params = new URLSearchParams(query_string);
var idValueUrl = params.get('id');

// DOM Elements
var alert = document.getElementById("alert_");
var alert_span_msg = document.getElementById("alert_msg");
var nav = document.getElementById("nav");

// Responsive styling
var card_attr = ['card', 'w-50', 'border-danger', 'border-1', 'text-danger', 'mx-auto', 'shadow-lg', 'mt-3'];
var alert_attr = ['alert', 'hidden_', 'alert-primary', 'd-flex', 'align-items-center', 'rounded-1', 'mx-auto', 'w-50'];
var nav_attr = ['sticky-top', 'navbar', 'navbar-expand-lg', 'navbar-light', 'bg-light', 'text-danger', 'shadow-sm'];

// Apply initial classes
alert.setAttribute("class", alert_attr[0]);
nav.setAttribute("class", nav_attr[0]);

// Responsive adjustments
if (vp_width > 768) {
    nav_attr.splice(6, 0, 'rounded-1', 'mx-2', 'mt-2', 'mb-2');
    for (let j = 1; j < nav_attr.length; j++) {
        nav.classList.add(nav_attr[j]);
        alert.classList.add(alert_attr[j]);
    }
} else {
    card_attr[1] = 'w-100';
    alert_attr[7] = 'w-100';
    for (let j = 1; j < nav_attr.length; j++) {
        nav.classList.add(nav_attr[j]);
        alert.classList.add(alert_attr[j]);
    }
    alert.classList.add('mt-3');
}

// Create a single post view
function createPostView(artigo) {
    var divmain = document.getElementById("_artigos");
    
    // Clear any existing content
    divmain.innerHTML = '';
    
    // Create card container
    var divcards = document.createElement("div");
    divcards.setAttribute("class", card_attr[0]);
    var id_attr = "card_" + artigo.id;
    divcards.setAttribute("id", id_attr);
    for (let j = 1; j < card_attr.length; j++) {
        divcards.classList.add(card_attr[j]);
    }
    
    // Card header with title
    var cardheader = document.createElement("div");
    cardheader.setAttribute("class", "card-header");
    
    var h5title = document.createElement("h1");
    h5title.setAttribute("class", "card-title h3 mb-0");
    
    var ctitle = document.createTextNode(artigo.titulo);
    
    // Card body with full content
    var divcontent = document.createElement("div");
    divcontent.setAttribute("class", "card-body");
    
    // Preserve line breaks in content
    var contentParagraphs = artigo.content.split('\n').filter(p => p.trim() !== '');
    var contentContainer = document.createElement("div");
    
    contentParagraphs.forEach(paragraph => {
        var p = document.createElement("p");
        p.setAttribute("class", "mb-3");
        p.textContent = paragraph;
        contentContainer.appendChild(p);
    });
    
    // Card footer with metadata
    var cardfooter = document.createElement("footer");
    cardfooter.setAttribute("class", "card-footer text-muted bg-light");
    
    var divrow = document.createElement("div");
    divrow.setAttribute("class", "row");
    
    var divcol = document.createElement("div");
    divcol.setAttribute("class", "col-md-8");
    
    var divcol2 = document.createElement("div");
    divcol2.setAttribute("class", "col-md-4");
    
    var spandate = document.createElement("span");
    spandate.setAttribute("id", "date_");
    spandate.setAttribute("class", "me-3");
    var contentdate = document.createTextNode(artigo.data);
    
    var spantime = document.createElement("span");
    spantime.setAttribute("id", "time_");
    spantime.setAttribute("class", "me-3");
    var contenttime = document.createTextNode(artigo.hora);
    
    var divauthor = document.createElement("div");
    divauthor.setAttribute("class", "text-end");
    var spanauthor = document.createElement("span");
    spanauthor.setAttribute("id", "author_");
    var contentauthor = document.createTextNode(artigo.author);
    
    // Set page title
    document.title = artigo.titulo + " - Vermelho de Paixão Archive";
    
    // Assemble the card
    addElement(divmain, divcards);
    addElement(divcards, cardheader);
    addElement(cardheader, h5title);
    addElement(h5title, ctitle);
    
    // Add image if available
    if (artigo.imgsrc && artigo.imgsrc !== 'None') {
        try {
            var imgWrapper = document.createElement("div");
            imgWrapper.setAttribute("class", "img-container text-center my-3");
            
            var img = document.createElement("img");
            img.setAttribute("class", "card-img-top img-fluid");
            img.setAttribute("src", artigo.imgsrc);
            img.setAttribute("alt", artigo.titulo.substring(0, 100));
            img.setAttribute("loading", "lazy");
            
            if (artigo.imgwth && artigo.imgwth !== 'None' && !isNaN(artigo.imgwth) && artigo.imgwth > 0) {
                img.setAttribute("width", artigo.imgwth);
            }
            if (artigo.imghgt && artigo.imghgt !== 'None' && !isNaN(artigo.imghgt) && artigo.imghgt > 0) {
                img.setAttribute("height", artigo.imghgt);
            }
            
            addElement(imgWrapper, img);
            
            // Insert image after header
            if (cardheader.nextSibling) {
                cardheader.parentNode.insertBefore(imgWrapper, cardheader.nextSibling);
            } else {
                addElement(divcards, imgWrapper);
            }
        } catch (e) {
            console.log("Error loading image:", e);
        }
    }
    
    addElement(divcards, divcontent);
    addElement(divcontent, contentContainer);
    addElement(divcards, cardfooter);
    addElement(cardfooter, divrow);
    addElement(divrow, divcol);
    addElement(divrow, divcol2);
    addElement(divcol, spandate);
    addElement(spandate, contentdate);
    addElement(divcol, spantime);
    addElement(spantime, contenttime);
    addElement(divcol2, divauthor);
    addElement(divauthor, spanauthor);
    addElement(spanauthor, contentauthor);
    
    // Initialize Disqus comments
    initializeDisqus(artigo.id);
    
    return divcards;
}

// Initialize Disqus comments
function initializeDisqus(postId) {
    if (typeof DISQUS !== 'undefined') {
        DISQUS.reset({
            reload: true,
            config: function () {
                this.page.url = window.location.href;
                this.page.identifier = 'post_' + postId;
                this.page.title = document.title;
            }
        });
    } else {
        // First time loading Disqus
        window.disqus_config = function () {
            this.page.url = window.location.href;
            this.page.identifier = 'post_' + postId;
            this.page.title = document.title;
        };
        
        (function() {
            var d = document, s = d.createElement('script');
            s.src = 'https://vermelhodepaixao2.disqus.com/embed.js';
            s.setAttribute('data-timestamp', +new Date());
            (d.head || d.body).appendChild(s);
        })();
    }
}

// Find and display post by ID
async function loadPostById(postId) {
    if (!postId) {
        showError(ErrorMsgs.error404);
        return;
    }
    var numericId = parseInt(postId);
    if (isNaN(numericId)) {
        showError(ErrorMsgs.error404);
        return;
    }
    try {
        var url = new URL("/api/archive", window.location.origin);
        url.searchParams.set("id", String(numericId));
        var res = await fetch(url);
        if (!res.ok) { showError(ErrorMsgs.error404); return; }
        var post = await res.json();
        if (!post || !post._id) { showError(ErrorMsgs.error404); return; }
        console.log('Post encontrado:', post._id, post._titulo);
        var artigo = {
            id: post._id,
            titulo: post._titulo,
            content: post._conteudo,
            data: post._data,
            hora: post._hora,
            author: post._autor,
            imgsrc: post._imgsrc,
            imgwth: post._imgwth,
            imghgt: post._imghgt
        };
        createPostView(artigo);
        alert.classList.add("hidden_");
    } catch (e) {
        console.error("Erro ao carregar artigo:", e);
        showError(ErrorMsgs.error404);
    }
}

// Show error message
function showError(message) {
    alert_span_msg.innerHTML = message;
    alert.classList.remove("hidden_");
    console.log(message);
    
    // Add a back button to index
    const main = document.getElementById("_artigos");
    main.innerHTML = '';
    
    const errorCard = document.createElement("div");
    errorCard.setAttribute("class", "card mx-auto mt-5");
    errorCard.style.maxWidth = "500px";
    
    errorCard.innerHTML = `
        <div class="card-body text-center">
            <h5 class="card-title text-danger">Artigo não encontrado</h5>
            <p class="card-text">${message}</p>
            <a href="index.html" class="btn btn-danger">
                <i class="bi bi-house-door"></i> Voltar para a página inicial
            </a>
        </div>
    `;
    
    addElement(main, errorCard);
}

// Load content when DOM is ready
document.addEventListener('DOMContentLoaded', function() {

    // ── quemsomos.html: render static card from quemSomos const ──
    if (window.location.pathname.includes('quemsomos')) {
        var divmain = document.getElementById("_artigos");
        divmain.innerHTML = '';

        var divcards = document.createElement("div");
        divcards.setAttribute("class", card_attr.join(' '));

        var cardheader = document.createElement("div");
        cardheader.setAttribute("class", "card-header");

        var h1title = document.createElement("h1");
        h1title.setAttribute("class", "card-title h3 mb-0");
        h1title.textContent = quemSomos.title;

        var divcontent = document.createElement("div");
        divcontent.setAttribute("class", "card-body");
        divcontent.innerHTML = quemSomos.content;

        var cardfooter = document.createElement("footer");
        cardfooter.setAttribute("class", "card-footer text-muted bg-light text-end");

        var spanauthor = document.createElement("span");
        spanauthor.textContent = quemSomos.author;

        addElement(cardheader, h1title);
        addElement(cardfooter, spanauthor);
        addElement(divcards, cardheader);
        addElement(divcards, divcontent);
        addElement(divcards, cardfooter);
        addElement(divmain, divcards);

        document.title = quemSomos.title + " - Vermelho de Paixão X";
        initializeDisqus('quemsomos');
        return;
    }

    // ── page.html: normal article loading ────────────────────────
    console.log('Carregando artigo com ID:', idValueUrl);
    loadPostById(idValueUrl);
});

// Handle search form submission
document.addEventListener('DOMContentLoaded', function() {
    const searchForm = document.querySelector('form[action="index.html"]');
    if (searchForm) {
        searchForm.addEventListener('submit', function(e) {
            const searchInput = document.getElementById('isearch');
            if (searchInput && searchInput.value.trim()) {
                // Redirect to index.html with search parameter
                this.action = `index.html?search=${encodeURIComponent(searchInput.value.trim())}`;
            } else {
                this.action = 'index.html';
            }
        });
    }
});