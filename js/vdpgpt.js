// Configuration
const vp_width = window.innerWidth;
const addElement = (f, c) => { f.appendChild(c); };
const ErrorMsgs = { 
    search_noresult: 'Sua pesquisa não trouxe resultados.',
    generation_error: 'Erro ao gerar artigo. Tente novamente.',
    no_query: 'Por favor, digite um tópico para gerar artigos.',
    generating: 'Gerando artigos...',
    success: 'Artigo(s) gerado(s) com sucesso!'
};
const QUOTA_STORAGE_KEY = 'vdpx_quota_reset_until';
let quotaCountdownInterval = null;

function getNextUtcResetTime(now) {
  if (!now) now = new Date();
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0));
  if (reset.getTime() <= now.getTime()) {
    reset.setUTCDate(reset.getUTCDate() + 1);
  }
  return reset;
}

function buildQuotaMessage(resetTime, now) {
  if (!now) now = new Date();
  const localTimeStr = resetTime.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  const remainingMs = Math.max(0, resetTime.getTime() - now.getTime());
  const hours = Math.floor(remainingMs / (1000 * 60 * 60));
  const minutes = Math.floor((remainingMs % (1000 * 60 * 60)) / (1000 * 60));
  return `Provedor de IA offline até ${localTimeStr}. (Faltam ${hours}hrs e ${String(minutes).padStart(2, '0')}min) :((`;
}

function persistQuotaUntil(resetTime) {
  try {
    localStorage.setItem(QUOTA_STORAGE_KEY, String(resetTime.getTime()));
  } catch (e) {
    console.warn('[VDPx] Could not persist quota state:', e);
  }
}

function clearQuotaState() {
  try {
    localStorage.removeItem(QUOTA_STORAGE_KEY);
  } catch (e) {}
}

function getPersistedQuotaResetTime() {
  try {
    const raw = localStorage.getItem(QUOTA_STORAGE_KEY);
    if (!raw) return null;
    const ts = parseInt(raw, 10);
    if (Number.isNaN(ts)) return null;
    return new Date(ts);
  } catch (e) {
    return null;
  }
}

function startQuotaCountdown(resetTime) {
  if (!resetTime) resetTime = getNextUtcResetTime();
  if (quotaCountdownInterval) {
    clearInterval(quotaCountdownInterval);
    quotaCountdownInterval = null;
  }

  function tick() {
    var now = new Date();
    if (now.getTime() >= resetTime.getTime()) {
      clearInterval(quotaCountdownInterval);
      quotaCountdownInterval = null;
      clearQuotaState();
      if (alert) alert.classList.add('hidden_');
      return;
    }
    if (alert_span_msg && alert) {
      alert_span_msg.innerHTML = buildQuotaMessage(resetTime, now);
      alert.classList.remove('hidden_');
    }
  }

  tick();
  quotaCountdownInterval = setInterval(tick, 30000);
}

function checkPersistedQuota() {
  var resetTime = getPersistedQuotaResetTime();
  if (!resetTime) return;
  var now = new Date();
  if (now.getTime() >= resetTime.getTime()) {
    clearQuotaState();
    return;
  }
  var message = buildQuotaMessage(resetTime, now);
  showAlert(message, 'error', true);
  startQuotaCountdown(resetTime);
}

const pageUrl = "xpage.html?id=";

var corpusProfile = null;

let isGenerating = false;
let lastGeneratedQuery = null;
const renderedArticleIds = new Set();

async function loadCorpus() {
  try {
    const res = await fetch('/api/corpus');
    if (res.ok) {
      corpusProfile = await res.json();
      console.log('[VDPx] Corpus loaded:', corpusProfile.stats.sampleSize, 'articles,', corpusProfile.exemplars.length, 'exemplars');
    } else {
      console.warn('[VDPx] Failed to load corpus:', res.status);
    }
  } catch (e) {
    console.warn('[VDPx] Corpus load error:', e);
  }
}

// API Configuration
const API_ENDPOINT = '/api/generate-text'; // Vercel serverless (Cloudflare Workers AI + Neon corpus)

// DOM Elements
var isearch = document.getElementById("isearch");
var alert = document.getElementById("alert_");
var alert_span_msg = document.getElementById("alert_msg");
var generation_status = document.getElementById("generation_status");
var generation_message = document.getElementById("generation_message");
var nav = document.getElementById("nav");

// Initialize error messages
alert_span_msg.innerHTML = ErrorMsgs.search_noresult;

// Responsive styling
var card_attr = ['card', 'w-50', 'border-danger', 'border-1', 'text-danger', 'mx-auto', 'shadow-lg', 'mt-3'];
var alert_attr = ['alert', 'hidden_', 'alert-primary', 'd-flex', 'align-items-center', 'rounded-1', 'mx-auto', 'w-50'];
var nav_attr = ['sticky-top', 'navbar', 'navbar-expand-lg', 'navbar-light', 'bg-light', 'text-danger', 'shadow-sm'];

alert.setAttribute("class", alert_attr[0]);
nav.setAttribute("class", nav_attr[0]);

if (vp_width > 768) {
    nav_attr.splice(6, 0, 'rounded-1', 'mx-2', 'mt-2', 'mb-2');
    for (j = 1; j < nav_attr.length; j++) {
        nav.classList.add(nav_attr[j]);
        alert.classList.add(alert_attr[j]);
    }
} else {
    card_attr[1] = 'vdpx-mobile-card';
    alert_attr[7] = 'w-75';
    for (j = 1; j < nav_attr.length; j++) {
        nav.classList.add(nav_attr[j]);
        alert.classList.add(alert_attr[j]);
    }
    alert.classList.add('mt-3');
}

// On portrait viewports, feed cards should match the visible width of the
// GPT banner (#gpt-banner). We store that width in a CSS custom property
// and apply it to .vdpx-mobile-card via CSS. Landscape phones fall back to
// the default 75% width.
function updateMobileCardWidth() {
    const isPortrait = window.innerHeight > window.innerWidth;
    const banner = document.getElementById('gpt-banner');
    const root = document.documentElement;

    if (!isPortrait || !banner) {
        root.style.removeProperty('--vdpx-card-width');
        return;
    }

    const width = banner.getBoundingClientRect().width;
    if (!width || width <= 0) {
        root.style.removeProperty('--vdpx-card-width');
        return;
    }

    root.style.setProperty('--vdpx-card-width', width + 'px');
}

updateMobileCardWidth();
window.addEventListener('resize', updateMobileCardWidth);
window.addEventListener('orientationchange', updateMobileCardWidth);

// ==================== ARTICLE FUNCTIONS ====================

// Helper function to add an image if available
function addImageIfAvailable(artigo, container) {
    if (artigo.imgsrc && artigo.imgsrc !== 'None') {
        try {
            var img = document.createElement("img");
            img.setAttribute("class", "card-img-top mt-2 mb-2");
            img.setAttribute("src", artigo.imgsrc);
            img.setAttribute("alt", artigo.titulo.substring(0, 50));
            img.setAttribute("loading", "lazy");
            if (artigo.imgwth && artigo.imgwth !== 'None') {
                img.setAttribute("width", artigo.imgwth);
            }
            if (artigo.imghgt && artigo.imghgt !== 'None') {
                img.setAttribute("height", artigo.imghgt);
            }
            addElement(container, img);
        } catch (e) {
            console.log("Error loading image:", e);
        }
    }
}

// Helper function to extract YouTube video ID
function extractYouTubeVideoId(url) {
    if (!url) return null;
    
    const patterns = [
        /(?:youtube\.com\/embed\/)([^?&]+)/,
        /(?:youtu\.be\/)([^?&]+)/,
        /(?:youtube\.com\/watch\?v=)([^?&]+)/,
        /(?:youtube\.com\/v\/)([^?&]+)/,
        /(?:youtube\.com\/embed\/)([^?&]+)/
    ];
    
    for (const pattern of patterns) {
        const match = url.match(pattern);
        if (match) return match[1];
    }
    
    return null;
}

// Helper function to create proper YouTube embed URL
function createYouTubeEmbedUrl(videoId, options = {}) {
    if (!videoId) return null;
    
    let embedUrl = `https://www.youtube.com/embed/${videoId}`;
    const params = [];
    
    if (options.autoplay) params.push('autoplay=1');
    if (options.loop) params.push('loop=1');
    if (options.controls === false) params.push('controls=0');
    if (options.modestbranding) params.push('modestbranding=1');
    
    if (params.length > 0) {
        embedUrl += '?' + params.join('&');
    }
    
    return embedUrl;
}

// Create the video embed for a post
function createVideoEmbed(videosrc, videowth, videohgt, title) {
    if (!videosrc || videosrc === 'None') return null;
    
    // Check if it's a YouTube URL
    const videoId = extractYouTubeVideoId(videosrc);
    
    if (videoId) {
        // Create YouTube embed URL with proper parameters
        const embedUrl = createYouTubeEmbedUrl(videoId, {
            modestbranding: true,
            controls: true,
            autoplay: false
        });
        
        const videoContainer = document.createElement("div");
        videoContainer.setAttribute("class", "embed-responsive embed-responsive-16by9 mt-2 mb-2");
        
        const iframe = document.createElement("iframe");
        iframe.setAttribute("class", "embed-responsive-item");
        iframe.setAttribute("src", embedUrl);
        iframe.setAttribute("title", title);
        iframe.setAttribute("frameborder", "0");
        iframe.setAttribute("allowfullscreen", "");
        iframe.setAttribute("allow", "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture");
        
        // Set responsive width/height
        iframe.setAttribute("width", "100%");
        iframe.setAttribute("height", "100%");
        
        videoContainer.appendChild(iframe);
        return videoContainer;
    }
    
    // Unsupported video source
    return null;
}

// Create a single post card
function createPostCard(artigo) {
    var divmain = document.getElementById("_artigos");
    
    // Create card container
    var divcards = document.createElement("div");
    divcards.setAttribute("class", card_attr[0]);
    var id_attr = "card_" + artigo.id;
    divcards.setAttribute("id", id_attr);
    for (j = 1; j < card_attr.length; j++) {
        divcards.classList.add(card_attr[j]);
    }
    
    // Card header with title
    var cardheader = document.createElement("div");
    cardheader.setAttribute("class", "card-header");
    
    var h5title = document.createElement("h5");
    h5title.setAttribute("class", "card-title");
    
    var link_title = document.createElement("a");
    link_title.setAttribute("class", "link-danger");
    link_title.setAttribute("href", pageUrl + artigo.id);
    link_title.setAttribute("title", artigo.titulo);
    
    var ctitle = document.createTextNode(
        artigo.titulo.length > 100 ? 
        artigo.titulo.substring(0, 100) + "..." : 
        artigo.titulo
    );
    
    // Card body with content
    var divcontent = document.createElement("div");
    divcontent.setAttribute("class", "card-body");
    
    var textcontent = document.createTextNode(artigo.content);
    
    // Card footer with metadata
    var cardfooter = document.createElement("footer");
    cardfooter.setAttribute("class", "card-footer text-muted");
    
    var divrow = document.createElement("div");
    divrow.setAttribute("class", "row");
    
    var divcol = document.createElement("div");
    divcol.setAttribute("class", "col");
    
    var divcol2 = document.createElement("div");
    divcol2.setAttribute("class", "col");
    
    var spandate = document.createElement("span");
    spandate.setAttribute("id", "date_");
    var contentdate = document.createTextNode(artigo.data);
    
    var spantime = document.createElement("span");
    spantime.setAttribute("id", "time_");
    spantime.setAttribute("class", "ms-1");
    var contenttime = document.createTextNode(artigo.hora);
    
    var divauthor = document.createElement("div");
    divauthor.setAttribute("class", "text-end");
    var spanauthor = document.createElement("span");
    spanauthor.setAttribute("id", "author_");
    var contentauthor = document.createTextNode(artigo.author);
    
    // Assemble the card
    addElement(divmain, divcards);
    addElement(divcards, cardheader);
    addElement(cardheader, h5title);
    addElement(h5title, link_title);
    addElement(link_title, ctitle);
    
    // Add video if available (priority over image)
    if (artigo.videosrc && artigo.videosrc !== 'None' && artigo.videosrc !== '') {
        try {
            const videoEmbed = createVideoEmbed(
                artigo.videosrc,
                artigo.videowth,
                artigo.videohgt,
                artigo.titulo.substring(0, 50)
            );
            
            if (videoEmbed) {
                addElement(divcards, videoEmbed);
            } else {
                // Fall back to image if video creation fails
                addImageIfAvailable(artigo, divcards);
            }
        } catch (e) {
            console.log("Error loading video:", e);
            // Fall back to image if video fails
            addImageIfAvailable(artigo, divcards);
        }
    } else {
        // Add image if available (only if no video)
        addImageIfAvailable(artigo, divcards);
    }
    
    addElement(divcards, divcontent);
    addElement(divcontent, textcontent);
    addElement(divcards, cardfooter);
    addElement(cardfooter, divrow);
    addElement(divrow, divcol);
    addElement(divrow, divcol2);
    addElement(divcol, spandate);
    addElement(divcol, spantime);
    addElement(spandate, contentdate);
    addElement(spantime, contenttime);
    addElement(divcol2, divauthor);
    addElement(divauthor, spanauthor);
    addElement(spanauthor, contentauthor);
    
    return divcards;
}

// Load a batch of posts
function loadPostsBatch(startIndex, batchSize) {
    const postsContainer = document.getElementById("_artigos");
    const postsToLoad = filteredPosts || allArticles;
    
    const endIndex = Math.min(startIndex + batchSize, postsToLoad.length);
    
    for (let i = startIndex; i < endIndex; i++) {
        const artigo = postsToLoad[i];
        
        if (!artigo || !artigo.id || renderedArticleIds.has(artigo.id)) continue;

        // Create the card using the existing createPostCard function
        createPostCard(artigo);
        renderedArticleIds.add(artigo.id);
    }
    
    return endIndex;
}

// Create and display a single generated article immediately
function displaySingleGeneratedArticle(article, index, total, generationInfo = {}) {
    // Clean the title by removing "**TÍTULO:**", "TÍTULO:", and similar patterns
    let cleanedTitle = article._titulo || '';
    
    // Clean common erroneous patterns from title
    cleanedTitle = cleanedTitle
        .replace(/^\*\*TÍTULO:\*\*\s*/i, '')  // Remove **TÍTULO:** at start
        .replace(/^\*\*TITULO:\*\*\s*/i, '')   // Remove **TITULO:** at start  
        .replace(/^TÍTULO:\s*/i, '')           // Remove TÍTULO: at start
        .replace(/^TITULO:\s*/i, '')           // Remove TITULO: at start
        .replace(/^\*\*TÍTULO \*\*\s*/i, '')   // Remove **TÍTULO ** at start
        .replace(/^\*\*TITULO \*\*\s*/i, '')   // Remove **TITULO ** at start
        .replace(/^TÍTULO \s*/i, '')           // Remove TÍTULO  at start
        .replace(/^TITULO \s*/i, '')           // Remove TITULO  at start
        .replace(/^\*\*/, '')                  // Remove remaining ** at start
        .replace(/\*\*$/, '')                  // Remove ** at end
        .trim();
    
    // Check if it's "artigo gerado" case
    const isArtigoGerado = cleanedTitle.toLowerCase().includes('artigo gerado') || 
                          cleanedTitle.toLowerCase() === 'artigo' ||
                          cleanedTitle.trim() === '';
    
    // If it's "artigo gerado", don't display it
    if (isArtigoGerado) {
        console.log(`⏭️  Pulando artigo ${index + 1}/${total}: "${article._titulo?.substring(0, 50)}..."`);
        console.log(`   Modelo usado: ${generationInfo.model || 'N/A'}`);
        console.log(`   Motivo: Título inválido ("Artigo Gerado")`);
        return null; // Skip displaying this article
    }
    
    // Clean common erroneous patterns from content
    let cleanedContent = article._conteudo || '';
    cleanedContent = cleanedContent
        .replace(/^\*\*CONTEÚDO:\*\*\s*/i, '')  // Remove **CONTEÚDO:** at start
        .replace(/^\*\*CONTEUDO:\*\*\s*/i, '')   // Remove **CONTEUDO:** at start
        .replace(/^CONTEÚDO:\s*/i, '')          // Remove CONTEÚDO: at start
        .replace(/^CONTEUDO:\s*/i, '')          // Remove CONTEUDO: at start
        .trim();
    
    // If title is still empty after cleaning, don't display
    if (!cleanedTitle || cleanedTitle.length < 5) {
        console.log(`⏭️  Pulando artigo ${index + 1}/${total}: Título muito curto após limpeza`);
        console.log(`   Título após limpeza: "${cleanedTitle}"`);
        return null; // Skip displaying this article
    }
    
    // If content is still empty after cleaning, use the original
    if (!cleanedContent) {
        cleanedContent = article._conteudo || '';
    }
    
    // Log what was cleaned (only if it was actually cleaned)
    if (cleanedTitle !== article._titulo) {
        console.log(`🧹 Artigo ${index + 1}/${total}: Título limpo`);
        console.log(`   Original: "${article._titulo?.substring(0, 50)}..."`);
        console.log(`   Limpo: "${cleanedTitle.substring(0, 50)}..."`);
    }
    
    // Create article object with cleaned data
    const artigo = {
        id: article._id,
        titulo: cleanedTitle,
        content: cleanedContent,
        data: article._data,
        hora: article._hora,
        author: article._autor,
        imgsrc: article._imgsrc,
        imgwth: article._imgwth,
        imghgt: article._imghgt,
        videosrc: article._videosrc || 'None',
        videowth: article._videowth || 'None',
        videohgt: article._videohgt || 'None'
    };

    if (renderedArticleIds.has(artigo.id)) return null;

    // Add to beginning of allArticles array
    allArticles.unshift(artigo);
    renderedArticleIds.add(artigo.id);

    // Get posts container
    const postsContainer = document.getElementById("_artigos");

    // Create the card (appends it to the DOM) and move it to the top
    createPostCard(artigo);

    const lastCard = postsContainer.lastElementChild;
    if (lastCard && postsContainer.firstChild !== lastCard) {
        postsContainer.insertBefore(lastCard, postsContainer.firstChild);
    }

    // Log generation details for this specific article
    console.log(`✅ Artigo ${index + 1}/${total}: "${artigo.titulo.substring(0, 50)}..."`);
    console.log(`   Modelo usado: ${generationInfo.model || 'N/A'}`);
    if (article._response_time) {
        console.log(`   Tempo de geração no servidor: ${article._response_time.toFixed(2)}s`);
    }

    return artigo;
}

// Show/hide loading indicator
function showLoading(show) {
    const loading = document.getElementById("loadingIndicator");
    const noMore = document.getElementById("noMorePosts");
    
    if (show) {
        loading.classList.remove("hidden_");
        noMore.classList.add("hidden_");
    } else {
        loading.classList.add("hidden_");
    }
}

// Show/hide no more posts message
function showNoMorePosts(show) {
    const noMore = document.getElementById("noMorePosts");
    const loading = document.getElementById("loadingIndicator");
    
    if (show) {
        noMore.classList.remove("hidden_");
        loading.classList.add("hidden_");
    } else {
        noMore.classList.add("hidden_");
    }
}

// Show/hide generation status
function showGenerationStatus(show, message = ErrorMsgs.generating) {
    if (generation_status && generation_message) {
        if (show) {
            generation_status.classList.remove("hidden_");
            generation_message.textContent = message;
        } else {
            generation_status.classList.add("hidden_");
        }
    }
}

// Show alert message
function showAlert(message, type = 'info', persist) {
    if (alert && alert_span_msg) {
        alert_span_msg.innerHTML = message;
        alert.classList.remove("hidden_");

        // Change alert class based on type
        alert.className = 'alert d-flex align-items-center rounded-1 mx-auto w-50';
        if (type === 'success') {
            alert.classList.add('alert-success');
        } else if (type === 'warning') {
            alert.classList.add('alert-warning');
        } else if (type === 'error' || type === 'danger') {
            alert.classList.add('alert-danger');
        } else {
            alert.classList.add('alert-primary');
        }

        // Auto-hide after 5 seconds unless persistent
        if (!persist) {
            setTimeout(() => {
                alert.classList.add("hidden_");
            }, 5000);
        }
    }
}

// Check if we need to load more posts
function checkScroll() {
    if (isLoading || !hasMore) return;
    
    const postsToLoad = filteredPosts || allArticles;
    const scrollPosition = window.innerHeight + window.scrollY;
    const pageHeight = document.documentElement.scrollHeight;
    const threshold = 500;
    
    if (scrollPosition >= pageHeight - threshold) {
        if (currentPage * postsPerPage < postsToLoad.length) {
            loadMorePosts();
        } else {
            hasMore = false;
            showNoMorePosts(true);
        }
    }
}

// Load more posts
function loadMorePosts() {
    if (isLoading) return;
    
    isLoading = true;
    showLoading(true);
    
    setTimeout(() => {
        const postsToLoad = filteredPosts || allArticles;
        const startIndex = currentPage * postsPerPage;
        
        if (startIndex < postsToLoad.length) {
            const endIndex = loadPostsBatch(startIndex, postsPerPage);
            currentPage++;
            
            if (endIndex >= postsToLoad.length) {
                hasMore = false;
                showNoMorePosts(true);
            } else {
                showLoading(false);
            }
        } else {
            hasMore = false;
            showNoMorePosts(true);
        }
        
        isLoading = false;
    }, 300);
}

// Reset posts and reload from beginning
function resetPosts() {
    const postsContainer = document.getElementById("_artigos");
    postsContainer.innerHTML = '';
    renderedArticleIds.clear();

    currentPage = 0;
    isLoading = false;
    hasMore = true;
    
    showNoMorePosts(false);
    showLoading(false);
    loadMorePosts();
}

// ==================== ARTICLE IMAGE GENERATION ====================

// Derive a concise image prompt from a generated article (title first, then content).
function deriveImagePrompt(article) {
    const titulo = (article._titulo || '').replace(/["']/g, '').trim();
    const conteudo = (article._conteudo || '').trim();

    let prompt = titulo;
    if (!prompt && conteudo) prompt = conteudo.replace(/\s+/g, ' ').slice(0, 120);

    if (!prompt) return null;
    if (prompt.length > 200) prompt = prompt.slice(0, 200);
    return prompt;
}

// News/sports articles use the photorealistic style from See & Type's style map.
function deriveImageStyle(article) {
    return 'realista';
}

// Fetch a generated article image through the same /api/generate-image proxy
// used by See & Type, with the same bounded 502 retry strategy (5 attempts, 0.5s backoff).
async function fetchArticleImage(prompt, style, context) {
    const MAX_RETRIES = 5;

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        const res = await fetch("/api/generate-image", {
            method : "POST",
            headers: { "Content-Type": "application/json" },
            body   : JSON.stringify({ prompt, style, context }),
        });

        if (res.ok) return res.json();

        if (res.status === 502 && attempt < MAX_RETRIES) {
            await new Promise(r => setTimeout(r, 500));
            continue;
        }
        throw new Error("Falha ao gerar imagem do artigo");
    }
}

// Generate articles from query
async function generateArticles(query) {
    if (isGenerating) return;

    if (!query || query.trim() === '') {
        showAlert(ErrorMsgs.no_query, 'warning');
        return;
    }

    isGenerating = true;
    lastGeneratedQuery = query;
    showGenerationStatus(true, ErrorMsgs.generating);

    try {
        // Record start time for client-side measurement
        const clientStartTime = Date.now();
        
        console.log(`🚀 Iniciando geração de 3 artigos...`);
        console.log(`   Query: "${query}"`);
        console.log(`   Endpoint: ${API_ENDPOINT}`);
        console.log(`   Contagem solicitada: 3 artigos`);
        
        const response = await fetch(API_ENDPOINT, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                query: query,
                count: 3,
                corpus: corpusProfile || undefined
            })
        });
        
        // Calculate client-side time
        const clientEndTime = Date.now();
        const clientTotalTime = clientEndTime - clientStartTime;
        
        console.log(`📊 Estatísticas da requisição:`);
        console.log(`   HTTP Status: ${response.status}`);
        console.log(`   Tempo total da requisição (cliente): ${clientTotalTime}ms`);
        
        if (!response.ok) {
            console.error(`❌ Erro HTTP! status: ${response.status}`);
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        const data = await response.json();
        
        console.log(`✅ Resposta recebida do servidor`);
        console.log(`   Sucesso: ${data.success}`);
        console.log(`   Modelo usado no servidor: ${data.model_used || 'N/A'}`);
        console.log(`   Total de artigos recebidos: ${data.articles ? data.articles.length : 0}`);
        
        if (data.rate_limited_models && data.rate_limited_models.length > 0) {
            console.log(`   Modelos com rate limit: ${data.rate_limited_models.join(', ')}`);
        }
        
        if (data.slow_models && data.slow_models.length > 0) {
            console.log(`   Modelos lentos: ${data.slow_models.join(', ')}`);
        }
        
        if (data.success && data.articles && data.articles.length > 0) {
            showGenerationStatus(false);
            
            console.log(`\n📈 RESUMO DA GERAÇÃO:`);
            console.log(`   Quantidade de artigos gerados: ${data.articles.length}`);
            console.log(`   Modelo final usado: ${data.model_used}`);
            console.log(`   Tempo total da requisição: ${clientTotalTime}ms`);
            console.log(`   Status HTTP: 200 OK\n`);
            
            let displayedCount = 0;

            // Display each article one at a time. Images are generated through
            // the same /api/generate-image proxy used by See & Type (Cloudflare
            // Workers AI / Flux), with the same bounded 502 retry strategy.
            for (let index = 0; index < data.articles.length; index++) {
                const article = data.articles[index];

                console.log(`\n🖼️ DEBUG Article ${index + 1} Image Info:`);
                console.log(`   Title: ${article._titulo?.substring(0, 50)}...`);
                console.log(`   _imgsrc exists: ${!!article._imgsrc}`);
                console.log(`   _imgsrc value: ${article._imgsrc === 'None' ? 'None' : article._imgsrc?.substring(0, 80) + '...'}`);
                console.log(`   _imgsrc length: ${article._imgsrc?.length || 0}`);
                console.log(`   _imgwth: ${article._imgwth}`);
                console.log(`   _imghgt: ${article._imghgt}`);
                console.log(`   Is base64: ${article._imgsrc?.startsWith('data:image/') || false}`);

                // Generate an image for articles that arrived without one,
                // reusing the exact request/response contract of See & Type.
                if (!article._imgsrc || article._imgsrc === 'None') {
                    // Use the LLM-generated image prompt if available, otherwise fall back to deriveImagePrompt
                    let prompt = article._imagePrompt || deriveImagePrompt(article);
                    const style = 'realista'; // always realista for articles

                    // Always ensure football context
                    if (prompt && !prompt.toLowerCase().includes('football') && !prompt.toLowerCase().includes('soccer') && !prompt.toLowerCase().includes('futebol')) {
                      prompt = 'football soccer ' + prompt;
                    }

                    if (prompt) {
                        try {
                            const img = await fetchArticleImage(prompt, style, 'article');
                            if (img && img.base64) {
                                article._imgsrc = `data:${img.mimeType || 'image/jpeg'};base64,${img.base64}`;
                                article._imgwth = article._imgwth || '780';
                                article._imghgt = article._imghgt || '720';
                                console.log(`   Imagem gerada via /api/generate-image (${style})`);
                            }
                        } catch (e) {
                            console.warn(`   Falha ao gerar imagem do artigo:`, e);
                        }
                    }
                }

                // Extract generation info from the article metadata
                const generationInfo = {
                    model: article._model || data.model_used,
                    responseTime: article._response_time,
                    clientTime: clientTotalTime
                };

                // Try to display the article (might skip if invalid)
                const displayed = displaySingleGeneratedArticle(article, index, data.articles.length, generationInfo);

                // If article was displayed, increment counter
                if (displayed) {
                    displayedCount++;
                }

                // If this is the last article, show final summary
                if (index === data.articles.length - 1) {
                    setTimeout(() => {
                        console.log(`🎉 GERAÇÃO COMPLETA!`);
                        console.log(`   Total de artigos recebidos: ${data.articles.length}`);
                        console.log(`   Artigos exibidos: ${displayedCount}`);
                        console.log(`   Artigos ignorados: ${data.articles.length - displayedCount}`);
                        console.log(`   Modelo final: ${data.model_used}`);
                        console.log(`   Tempo total: ${clientTotalTime}ms`);
                        console.log(`   Status: 200 OK`);

                        if (displayedCount === 0) {
                            showAlert('Nenhum artigo válido foi gerado. Tente novamente.', 'warning');
                        }
                    }, 500);
                }

                // 300ms delay between displaying each article (visual effect)
                if (index < data.articles.length - 1) {
                    await new Promise(r => setTimeout(r, 300));
                }
            }
        } else {
            showGenerationStatus(false);
            if (data.error_type === 'quota_exhausted') {
                var resetTime = getNextUtcResetTime();
                var message = buildQuotaMessage(resetTime);
                console.error('❌ Falha na geração: ' + message);
                showAlert(message, 'error', true);
                persistQuotaUntil(resetTime);
                startQuotaCountdown(resetTime);
            } else {
                console.error('❌ Falha na geração: ' + (data.error || ErrorMsgs.generation_error));
                showAlert(data.error || ErrorMsgs.generation_error, 'error');
            }
        }
    } catch (error) {
        console.error('❌ Erro na geração:', error);
        showGenerationStatus(false);
        
        if (error.message.includes('Failed to fetch') || error.message.includes('NetworkError')) {
            console.error('   Servidor de geração não está respondendo');
            showAlert('Servidor de geração não está respondendo. Tente novamente.', 'error');
        } else {
            console.error(`   Detalhes do erro: ${error.message}`);
            showAlert(ErrorMsgs.generation_error, 'error');
        }
    } finally {
        isGenerating = false;
    }
}

// Initialize search from URL
function initSearchFromUrl() {
    const qs = window.location.search;
    if (qs && qs !== "?" && qs !== "?query=") {
        const params = new URLSearchParams(qs);
        const queryValue = params.get('query');
        
        if (queryValue) {
            if (lastGeneratedQuery === queryValue) return;
            isearch.value = queryValue;
            generateArticles(queryValue);
        } else {
            resetPosts();
        }
    } else {
        resetPosts();
    }
}

// Debounced scroll handler
let scrollTimeout;
function debouncedCheckScroll() {
    clearTimeout(scrollTimeout);
    scrollTimeout = setTimeout(checkScroll, 100);
}

// ==================== INITIALIZATION ====================

// Global variable to hold all articles (both old and generated)
let allArticles = [];

// Initialize everything when DOM is loaded
document.addEventListener('DOMContentLoaded', async function() {
    console.log('DOM loaded, initializing...');
    
    // Combine articles from both sources
    allArticles = [];
    
    // Add old articles from materias_combined.js if available
    if (typeof x_old !== 'undefined' && Array.isArray(x_old)) {
        console.log(`Loaded ${x_old.length} old articles from materias_combined.js`);
        
        // Convert old articles to the same format as generated articles
        x_old.forEach(oldArticle => {
            const artigo = {
                id: oldArticle._id,
                titulo: oldArticle._titulo,
                content: oldArticle._conteudo,
                data: oldArticle._data,
                hora: oldArticle._hora,
                author: oldArticle._autor,
                imgsrc: oldArticle._imgsrc,
                imgwth: oldArticle._imgwth,
                imghgt: oldArticle._imghgt,
                videosrc: oldArticle._videosrc || 'None',
                videowth: oldArticle._videowth || 'None',
                videohgt: oldArticle._videohgt || 'None'
            };
            allArticles.push(artigo);
        });
    } else {
        console.warn('Old articles (x_old) not found or not an array');
    }
    
    // Add generated articles from materias_generated.js if available
    if (typeof x !== 'undefined' && Array.isArray(x)) {
        console.log(`Loaded ${x.length} generated articles from materias_generated.js`);
        
        // Convert generated articles to the same format
        x.forEach(genArticle => {
            const artigo = {
                id: genArticle._id,
                titulo: genArticle._titulo,
                content: genArticle._conteudo,
                data: genArticle._data,
                hora: genArticle._hora,
                author: genArticle._autor,
                imgsrc: genArticle._imgsrc,
                imgwth: genArticle._imgwth,
                imghgt: genArticle._imghgt,
                videosrc: genArticle._videosrc || 'None',
                videowth: genArticle._videowth || 'None',
                videohgt: genArticle._videohgt || 'None'
            };
            allArticles.push(artigo);
        });
    } else {
        console.warn('Generated articles (x) not found or not an array');
    }
    
    function parseArticleDate(artigo) {
        const pad2 = n => String(n).padStart(2, '0');
        const monthMap = {
            'jan': 1, 'fev': 2, 'mar': 3, 'abr': 4, 'mai': 5, 'jun': 6,
            'jul': 7, 'ago': 8, 'set': 9, 'out': 10, 'nov': 11, 'dez': 12,
            'janeiro': 1, 'fevereiro': 2, 'marco': 3, 'abril': 4, 'maio': 5,
            'junho': 6, 'julho': 7, 'agosto': 8, 'setembro': 9, 'outubro': 10,
            'novembro': 11, 'dezembro': 12
        };

        const data = String(artigo.data || '').trim();
        const hora = String(artigo.hora || '00:00').trim();
        const timePart = /^\d{1,2}:\d{2}(?::\d{2})?$/.test(hora) ? hora : '00:00';

        // Generated articles: dd/mm/yyyy
        let m = data.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (m) {
            const iso = `${m[3]}-${pad2(m[2])}-${pad2(m[1])}T${timePart}`;
            const d = new Date(iso);
            if (!isNaN(d.getTime())) return d.getTime();
        }

        // Old articles: "11 de abr. de 2024" or "11 de abril de 2024"
        m = data.match(/^(\d{1,2})\s+de\s+([a-zA-ZçÇ]+)\.?\s+de\s+(\d{4})$/);
        if (m) {
            const monthKey = m[2].toLowerCase().replace(/\./g, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            const month = monthMap[monthKey];
            if (month) {
                const iso = `${m[3]}-${pad2(month)}-${pad2(m[1])}T${timePart}`;
                const d = new Date(iso);
                if (!isNaN(d.getTime())) return d.getTime();
            }
        }

        // Fallback for any other parseable format
        const d = new Date(data + (timePart !== '00:00' ? 'T' + timePart : ''));
        if (!isNaN(d.getTime())) return d.getTime();

        // Invalid/empty dates sort last when using newest-first (dateB - dateA)
        return 0;
    }

    // Sort articles by date (newest first)
    allArticles.sort((a, b) => parseArticleDate(b) - parseArticleDate(a));
    
    console.log(`Total articles loaded: ${allArticles.length}`);
    
    // Set up event listeners
    window.addEventListener('scroll', debouncedCheckScroll);
    
    // Search form handler (generation form)
    const searchForm = document.getElementById('searchForm');
    if (searchForm) {
        searchForm.addEventListener('submit', function(e) {
            e.preventDefault();
            const query = isearch.value.trim();
            if (query) {
                // Update URL with query parameter
                const url = new URL(window.location);
                url.searchParams.set('query', query);
                window.history.pushState({}, '', url);
                
                generateArticles(query);
            } else {
                showAlert(ErrorMsgs.no_query, 'warning');
            }
        });
    }
    
    // Load style corpus for article generation
    await loadCorpus();

    // Initial load
    initSearchFromUrl();

    // Restore persisted quota-offline notice if still active
    checkPersistedQuota();
});

// Handle browser back/forward buttons
window.addEventListener('popstate', function() {
    if (isGenerating) return;
    initSearchFromUrl();
});