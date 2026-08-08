// Configuration
const vp_width = window.innerWidth;
const addElement = (f, c) => { f.appendChild(c); };
const ErrorMsgs = { search_noresult: 'Sua pesquisa n&#227;o trouxe resultados.' };
const pageUrl = "page.html?id=";

// DOM Elements
var isearch = document.getElementById("isearch");
var alert = document.getElementById("alert_");
var alert_span_msg = document.getElementById("alert_msg");
alert_span_msg.innerHTML = ErrorMsgs.search_noresult;
var nav = document.getElementById("nav");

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
    card_attr[1] = 'w-75';
    alert_attr[7] = 'w-75';
    for (j = 1; j < nav_attr.length; j++) {
        nav.classList.add(nav_attr[j]);
        alert.classList.add(alert_attr[j]);
    }
    alert.classList.add('mt-3');
}

// ── State (API-backed) ──
let archiveArticles = [];
let searchResults = [];
let searchMode = false;
let currentPage = 0;
let isLoading = false;
let hasMore = true;
let postsPerPage = 10;
let lastPos = null;

function postsToLoad() {
    return searchMode ? searchResults : archiveArticles;
}

// ── API calls ──
async function fetchBlock(afterPos) {
    var url = new URL("/api/archive", window.location.origin);
    url.searchParams.set("limit", String(postsPerPage));
    if (afterPos != null) url.searchParams.set("after", String(afterPos));
    var res = await fetch(url);
    if (!res.ok) throw new Error("Server error " + res.status);
    return res.json();
}

async function fetchSearch(term) {
    var url = new URL("/api/archive", window.location.origin);
    url.searchParams.set("q", term);
    var res = await fetch(url);
    if (!res.ok) throw new Error("Server error " + res.status);
    return res.json();
}

// ── Render helpers ──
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

function extractYouTubeVideoId(url) {
    if (!url) return null;
    var patterns = [
        /(?:youtube\.com\/embed\/)([^?&]+)/,
        /(?:youtu\.be\/)([^?&]+)/,
        /(?:youtube\.com\/watch\?v=)([^?&]+)/,
        /(?:youtube\.com\/v\/)([^?&]+)/,
        /(?:youtube\.com\/embed\/)([^?&]+)/
    ];
    for (var i = 0; i < patterns.length; i++) {
        var match = url.match(patterns[i]);
        if (match) return match[1];
    }
    return null;
}

function createYouTubeEmbedUrl(videoId, options) {
    if (!videoId) return null;
    options = options || {};
    var embedUrl = 'https://www.youtube.com/embed/' + videoId;
    var params = [];
    if (options.autoplay) params.push('autoplay=1');
    if (options.loop) params.push('loop=1');
    if (options.controls === false) params.push('controls=0');
    if (options.modestbranding) params.push('modestbranding=1');
    if (params.length > 0) embedUrl += '?' + params.join('&');
    return embedUrl;
}

function createVideoEmbed(videosrc, videowth, videohgt, title) {
    if (!videosrc || videosrc === 'None') return null;
    var videoId = extractYouTubeVideoId(videosrc);
    if (videoId) {
        var embedUrl = createYouTubeEmbedUrl(videoId, { modestbranding: true, controls: true, autoplay: false });
        var videoContainer = document.createElement("div");
        videoContainer.setAttribute("class", "embed-responsive embed-responsive-16by9 mt-2 mb-2");
        var iframe = document.createElement("iframe");
        iframe.setAttribute("class", "embed-responsive-item");
        iframe.setAttribute("src", embedUrl);
        iframe.setAttribute("title", title);
        iframe.setAttribute("frameborder", "0");
        iframe.setAttribute("allowfullscreen", "");
        iframe.setAttribute("allow", "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture");
        iframe.setAttribute("width", "100%");
        iframe.setAttribute("height", "100%");
        videoContainer.appendChild(iframe);
        return videoContainer;
    }
    return null;
}

function createPostCard(artigo) {
    var divmain = document.getElementById("_artigos");
    var divcards = document.createElement("div");
    divcards.setAttribute("class", card_attr[0]);
    var id_attr = "card_" + artigo.id;
    divcards.setAttribute("id", id_attr);
    for (j = 1; j < card_attr.length; j++) {
        divcards.classList.add(card_attr[j]);
    }
    var cardheader = document.createElement("div");
    cardheader.setAttribute("class", "card-header");
    var h5title = document.createElement("h5");
    h5title.setAttribute("class", "card-title");
    var link_title = document.createElement("a");
    link_title.setAttribute("class", "link-danger");
    link_title.setAttribute("href", pageUrl + artigo.id);
    link_title.setAttribute("title", artigo.titulo);
    var ctitle = document.createTextNode(
        artigo.titulo.length > 100 ? artigo.titulo.substring(0, 100) + "..." : artigo.titulo
    );
    var divcontent = document.createElement("div");
    divcontent.setAttribute("class", "card-body");
    var textcontent = document.createTextNode(artigo.content);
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
    addElement(divmain, divcards);
    addElement(divcards, cardheader);
    addElement(cardheader, h5title);
    addElement(h5title, link_title);
    addElement(link_title, ctitle);
    if (artigo.videosrc && artigo.videosrc !== 'None' && artigo.videosrc !== '') {
        try {
            var videoEmbed = createVideoEmbed(artigo.videosrc, artigo.videowth, artigo.videohgt, artigo.titulo.substring(0, 50));
            if (videoEmbed) { addElement(divcards, videoEmbed); }
            else { addImageIfAvailable(artigo, divcards); }
        } catch (e) { console.log("Error loading video:", e); addImageIfAvailable(artigo, divcards); }
    } else { addImageIfAvailable(artigo, divcards); }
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

function loadPostsBatch(startIndex, batchSize) {
    var list = postsToLoad();
    var endIndex = Math.min(startIndex + batchSize, list.length);
    for (var i = startIndex; i < endIndex; i++) {
        var p = list[i];
        var artigo = {
            id: p._id,
            titulo: p._titulo,
            content: p._conteudo,
            data: p._data,
            hora: p._hora,
            author: p._autor,
            imgsrc: p._imgsrc,
            imgwth: p._imgwth,
            imghgt: p._imghgt,
            videosrc: p._videosrc || 'None',
            videowth: p._videowth || 'None',
            videohgt: p._videohgt || 'None'
        };
        createPostCard(artigo);
    }
    return endIndex;
}

// ── Loading indicators ──
function showLoading(show) {
    var loading = document.getElementById("loadingIndicator");
    var noMore = document.getElementById("noMorePosts");
    if (show) { loading.classList.remove("hidden_"); noMore.classList.add("hidden_"); }
    else { loading.classList.add("hidden_"); }
}

function showNoMorePosts(show) {
    var noMore = document.getElementById("noMorePosts");
    var loading = document.getElementById("loadingIndicator");
    if (show) { noMore.classList.remove("hidden_"); loading.classList.add("hidden_"); }
    else { noMore.classList.add("hidden_"); }
}

// ── Infinite scroll + search ──
function checkScroll() {
    if (isLoading) return;
    var list = postsToLoad();
    if (searchMode && currentPage * postsPerPage >= list.length) {
        hasMore = false;
        showNoMorePosts(true);
        return;
    }
    if (!hasMore) { showNoMorePosts(true); return; }
    var scrollPosition = window.innerHeight + window.scrollY;
    var pageHeight = document.documentElement.scrollHeight;
    if (scrollPosition >= pageHeight - 500) loadMorePosts();
}

async function loadMorePosts() {
    if (isLoading) return;
    isLoading = true;
    showLoading(true);
    try {
        if (searchMode) {
            var start = currentPage * postsPerPage;
            loadPostsBatch(start, postsPerPage);
            currentPage++;
            if (currentPage * postsPerPage >= searchResults.length) hasMore = false;
        } else {
            var data = await fetchBlock(lastPos);
            archiveArticles.push.apply(archiveArticles, data.articles);
            var start = currentPage * postsPerPage;
            loadPostsBatch(start, data.articles.length);
            currentPage++;
            lastPos = data.nextAfter;
            hasMore = data.hasMore;
        }
        if (!hasMore) showNoMorePosts(true);
        else showLoading(false);
    } catch (e) {
        console.error("Erro ao carregar artigos:", e);
        alert.classList.remove("hidden_");
        alert_span_msg.innerHTML = ErrorMsgs.search_noresult;
    } finally { isLoading = false; }
}

async function performSearch(searchTerm) {
    if (!searchTerm || searchTerm.trim() === '') {
        searchMode = false;
        searchResults = [];
        resetPosts();
        return;
    }
    try {
        var data = await fetchSearch(searchTerm.trim());
        searchResults = data.articles || [];
        searchMode = true;
        resetPosts();
        if (searchResults.length === 0) {
            alert.classList.remove("hidden_");
            alert_span_msg.innerHTML = ErrorMsgs.search_noresult;
        } else { alert.classList.add("hidden_"); }
    } catch (e) {
        console.error("Erro na busca:", e);
        alert.classList.remove("hidden_");
        alert_span_msg.innerHTML = ErrorMsgs.search_noresult;
    }
}

function resetPosts() {
    document.getElementById("_artigos").innerHTML = '';
    currentPage = 0;
    isLoading = false;
    hasMore = true;
    showNoMorePosts(false);
    showLoading(false);
    if (!searchMode) { archiveArticles = []; lastPos = null; }
    loadMorePosts();
}

function initSearchFromUrl() {
    if (query_string && query_string !== "?" && query_string !== "?search=") {
        var params = new URLSearchParams(query_string);
        var searchValue = params.get('search');
        if (searchValue) { isearch.value = searchValue; performSearch(searchValue); }
        else { resetPosts(); }
    } else { resetPosts(); }
}

var scrollTimeout;
function debouncedCheckScroll() {
    clearTimeout(scrollTimeout);
    scrollTimeout = setTimeout(checkScroll, 100);
}

document.addEventListener('DOMContentLoaded', function() {
    window.addEventListener('scroll', debouncedCheckScroll);
    var searchForm = document.getElementById('searchForm');
    if (searchForm) {
        searchForm.addEventListener('submit', function(e) {
            e.preventDefault();
            performSearch(isearch.value);
            var url = new URL(window.location);
            if (isearch.value.trim()) { url.searchParams.set('search', isearch.value); }
            else { url.searchParams.delete('search'); }
            window.history.pushState({}, '', url);
        });
    }
    initSearchFromUrl();
});

window.addEventListener('popstate', function() { initSearchFromUrl(); });
