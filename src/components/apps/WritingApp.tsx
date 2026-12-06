// src/components/apps/WritingApp.tsx
import { useState, useEffect, useRef, useMemo } from 'react';
import { useWindow } from '../window/Window';
import { useWindowsStore } from '../../store/windows';
import { useContentStore } from '../../store/content';
import { getReadingUrl, loadPostBody, resolvePublishedArticleUrls, usesOnlinePosts, type LoadedPostBody } from '../../lib/post-source';
import { marked } from 'marked';
import markedKatex from 'marked-katex-extension';
import 'katex/dist/katex.min.css';
import './WritingApp.css';

marked.use(markedKatex({
  throwOnError: false,
  nonStandard: true,
}));

const postBodyCache = new Map<string, LoadedPostBody>();

type BodyLoadState = {
  postId: string | null;
  status: 'idle' | 'loading' | 'error';
};

function normalizeDisplayMathBlocks(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const normalized: string[] = [];
  let inCodeFence = false;
  let inDisplayMath = false;

  lines.forEach((line, index) => {
    if (/^\s*(```|~~~)/.test(line)) {
      inCodeFence = !inCodeFence;
    }

    if (!inCodeFence && line.trim() === '$$') {
      const previousLine = normalized[normalized.length - 1];
      if (!inDisplayMath && previousLine?.trim()) {
        normalized.push('');
      }

      normalized.push(line);
      inDisplayMath = !inDisplayMath;

      if (!inDisplayMath && lines[index + 1]?.trim()) {
        normalized.push('');
      }
      return;
    }

    normalized.push(line);
  });

  return normalized.join('\n');
}

type FilterCategory = 'all' | 'tech' | 'life' | 'project' | 'note';

export default function WritingApp() {
  const { winId } = useWindow();
  const setWindowNavigation = useWindowsStore(s => s.setWindowNavigation);
  
  // 全局内容联动 store
  const { posts, activePostId, setActivePostId, activeTag, setActiveTag, postSyncStatus, postRefreshVersion, refreshPosts } = useContentStore();
  const onlineArticles = usesOnlinePosts();

  const [activeCategory, setActiveCategory] = useState<FilterCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [bodyLoadState, setBodyLoadState] = useState<BodyLoadState>({ postId: null, status: 'idle' });
  const [bodyRetryKey, setBodyRetryKey] = useState(0);
  const [, refreshBodyCache] = useState(0);
  const readerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (readerRef.current) readerRef.current.scrollTop = 0;
  }, [activePostId]);

  // 5. 监听技能树等其他应用发出的 activeTag 检索信号
  useEffect(() => {
    if (activeTag) {
      setSearchQuery(activeTag);
      setActiveCategory('all'); // 重置分类至 ALL 保证检索可见性
      setActiveTag(null); // 即刻销毁总线信号，避免阻碍用户二次检索
    }
  }, [activeTag, setActiveTag]);

  // 内部导航历史状态栈 (以存储文章的 ID 为准，如果 ID 为空表示列表首页)
  const [historyStack, setHistoryStack] = useState<(string | null)[]>([activePostId]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const isNavigatingRef = useRef(false);

  // 1. 过滤和搜索文章列表
  const filteredPosts = useMemo(() => {
    return posts.filter(post => {
      const matchCat = activeCategory === 'all' || post.data.category === activeCategory;
      const matchSearch = !searchQuery || 
        post.data.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        post.data.summary?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        post.data.tags.some(tag => tag.toLowerCase().includes(searchQuery.toLowerCase()));
      return matchCat && matchSearch;
    });
  }, [posts, activeCategory, searchQuery]);

  // 获取当前选中的文章详情
  const currentPost = useMemo(() => {
    return posts.find(p => p.id === activePostId) || null;
  }, [posts, activePostId]);

  // Android checks for the latest body on each open/refresh, retaining offline copies.
  useEffect(() => {
    if (!currentPost || currentPost.data.link || (!onlineArticles && postBodyCache.has(currentPost.id))) {
      setBodyLoadState({ postId: currentPost?.id ?? null, status: 'idle' });
      return;
    }

    const controller = new AbortController();
    const postId = currentPost.id;
    setBodyLoadState({ postId, status: 'loading' });

    void loadPostBody(currentPost.slug, controller.signal)
      .then(payload => {
        if (controller.signal.aborted) return;
        postBodyCache.set(postId, payload);
        refreshBodyCache(version => version + 1);
        setBodyLoadState({ postId, status: 'idle' });
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        console.error(`Failed to load post body: ${postId}`, error);
        setBodyLoadState({ postId, status: 'error' });
      });

    return () => controller.abort();
  }, [currentPost, bodyRetryKey, postRefreshVersion, onlineArticles]);

  // 2. 选择文章（推动导航栈）
  const handleSelectPost = (postId: string | null) => {
    if (postId === activePostId) return;
    setActivePostId(postId);

    if (!isNavigatingRef.current) {
      const nextStack = historyStack.slice(0, historyIndex + 1);
      nextStack.push(postId);
      setHistoryStack(nextStack);
      setHistoryIndex(nextStack.length - 1);
    }
  };

  // 3. 绑定窗口前进后退协议
  useEffect(() => {
    const handleGoBack = () => {
      if (historyIndex > 0) {
        isNavigatingRef.current = true;
        const prevIndex = historyIndex - 1;
        setHistoryIndex(prevIndex);
        setActivePostId(historyStack[prevIndex]);
        setTimeout(() => { isNavigatingRef.current = false; }, 0);
      }
    };

    const handleGoForward = () => {
      if (historyIndex < historyStack.length - 1) {
        isNavigatingRef.current = true;
        const nextIndex = historyIndex + 1;
        setHistoryIndex(nextIndex);
        setActivePostId(historyStack[nextIndex]);
        setTimeout(() => { isNavigatingRef.current = false; }, 0);
      }
    };

    setWindowNavigation(winId, {
      canGoBack: historyIndex > 0,
      canGoForward: historyIndex < historyStack.length - 1,
      onBack: handleGoBack,
      onForward: handleGoForward,
    });

    return () => {
      setWindowNavigation(winId, {
        canGoBack: false,
        canGoForward: false,
        onBack: undefined,
        onForward: undefined,
      });
    };
  }, [winId, historyIndex, historyStack, setWindowNavigation, setActivePostId]);

  // 4. 当全局 activePostId 被其它应用（如 Spotlight 搜索结果）改变时，同步更新内部导航栈
  useEffect(() => {
    if (activePostId !== historyStack[historyIndex]) {
      // 外部改变引起的 activePostId 变更
      const nextStack = historyStack.slice(0, historyIndex + 1);
      nextStack.push(activePostId);
      setHistoryStack(nextStack);
      setHistoryIndex(nextStack.length - 1);
    }
  }, [activePostId]);

  const loadedBody = currentPost && !currentPost.data.link
    ? postBodyCache.get(currentPost.id)
    : undefined;
  const currentPostBody = loadedBody?.body;

  // 将按需加载的 Markdown 转为 HTML
  const renderedHTML = useMemo(() => {
    if (!currentPost || currentPost.data.link || currentPostBody === undefined) return '';
    try {
      const html = marked.parse(normalizeDisplayMathBlocks(currentPostBody), { async: false });
      return resolvePublishedArticleUrls(html, currentPost.slug);
    } catch (e) {
      return '<p>文章解析失败...</p>';
    }
  }, [currentPost, currentPostBody]);

  const currentPostLoadFailed = Boolean(
    currentPost
    && bodyLoadState.postId === currentPost.id
    && bodyLoadState.status === 'error'
  );

  return (
    <div className="writing-app-container" data-reading={Boolean(currentPost)}>
      {/* ===== 左栏: 文章列表 ===== */}
      <aside className="writing-sidebar">
        {onlineArticles && (
          <div className="writing-sync">
            <span role="status">{
              postSyncStatus === 'syncing' ? '正在更新文章目录…'
                : postSyncStatus === 'online' ? '文章目录已联网更新'
                  : postSyncStatus === 'offline' ? '暂时无法联网，使用本地目录'
                    : '本地文章目录'
            }</span>
            <button type="button" disabled={postSyncStatus === 'syncing'} onClick={() => { void refreshPosts(); }}>刷新文章</button>
          </div>
        )}
        {/* 顶部搜索框 */}
        <div className="writing-search">
          <input 
            type="text" 
            placeholder="搜索文章与 mission..."
            aria-label="搜索文章"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        {/* 分类过滤器 */}
        <div className="writing-categories">
          {(['all', 'tech', 'life', 'project', 'note'] as const).map(cat => (
            <button
              key={cat}
              className={`writing-cat-btn ${activeCategory === cat ? 'writing-cat-btn--active' : ''}`}
              onClick={() => {
                setActiveCategory(cat);
                handleSelectPost(null); // 切换分类时默认回到首页
              }}
            >
              {cat === 'all' && '📚 ALL'}
              {cat === 'tech' && '💻 TECH'}
              {cat === 'life' && '🌿 LIFE'}
              {cat === 'project' && '⚡ PROJ'}
              {cat === 'note' && '📝 NOTE'}
            </button>
          ))}
        </div>

        {/* 滚动列表 */}
        <div className="writing-list">
          {filteredPosts.map(post => {
            const isActive = post.id === activePostId;
            const isNote = post.data.category === 'note';
            
            return (
              <div
                key={post.id}
                className={`writing-item-card ${isActive ? 'writing-item-card--active' : ''} ${isNote ? 'writing-item-card--note' : ''}`}
                onClick={() => handleSelectPost(post.id)}
              >
                <div className="writing-item-header">
                  <span className="writing-item-date">{post.data.date}</span>
                  <div className="writing-item-actions">
                    {post.data.status && (
                      <span className={`writing-note-status writing-note-status--${post.data.status.toLowerCase()}`}>
                        {post.data.status}
                      </span>
                    )}
                    <a
                      className="writing-item-permalink"
                      href={getReadingUrl(post.slug)}
                      onClick={event => event.stopPropagation()}
                      aria-label={`${onlineArticles ? '在浏览器阅读' : '在独立页面阅读'}《${post.data.title}》`}
                      title={onlineArticles ? '在浏览器阅读' : '独立阅读'}
                    >
                      ↗
                    </a>
                  </div>
                </div>
                <h4 className="writing-item-title">{post.data.title}</h4>
                <p className="writing-item-summary">{post.data.summary}</p>
                <div className="writing-item-tags">
                  {post.data.tags.slice(0, 3).map(t => (
                    <span key={t} className="writing-item-tag">#{t}</span>
                  ))}
                </div>
              </div>
            );
          })}
          {filteredPosts.length === 0 && (
            <div className="writing-list-empty">无相关匹配文章</div>
          )}
        </div>
      </aside>

      {/* ===== 右栏: 正文阅读器 ===== */}
      <main className="writing-reader" ref={readerRef}>
        {currentPost ? (
          <div className="writing-article animate-fade-in-up">
            <div className="writing-reader-toolbar">
              <button type="button" onClick={() => handleSelectPost(null)}>← 返回文章列表</button>
            </div>
            {/* 文章头部信息 */}
            <header className="writing-article-header">
              <div className="writing-article-meta">
                <div className="writing-article-meta__primary">
                  <span className="writing-article-category">
                    {currentPost.data.category.toUpperCase()}
                  </span>
                  <span className="writing-article-date">{currentPost.data.date}</span>
                </div>
                <a
                  className="writing-article-permalink"
                  href={getReadingUrl(currentPost.slug)}
                  aria-label={`${onlineArticles ? '在浏览器阅读' : '在独立页面阅读'}《${currentPost.data.title}》`}
                >
                  {onlineArticles ? '浏览器阅读' : '独立阅读'} <span aria-hidden="true">↗</span>
                </a>
              </div>
              <h1 className="writing-article-title">{currentPost.data.title}</h1>
              
              <div className="writing-article-tags">
                {currentPost.data.tags.map(t => (
                  <span key={t} className="writing-article-tag">#{t}</span>
                ))}
              </div>
            </header>

            {onlineArticles && !currentPost.data.link && (
              <div className="writing-sync writing-sync--body">
                <span role="status">{
                  bodyLoadState.status === 'loading' ? '正在检查最新正文…'
                    : currentPostLoadFailed ? '正文暂时不可用'
                      : loadedBody?.source === 'online' ? '已获取最新正文'
                        : loadedBody?.source === 'cached' ? '离线阅读：已保存的正文'
                          : loadedBody?.source === 'bundled' ? '离线阅读：内置正文' : ''
                }</span>
                <button type="button" disabled={bodyLoadState.status === 'loading'} onClick={() => setBodyRetryKey(key => key + 1)}>更新正文</button>
              </div>
            )}

            {/* 文章正文区 */}
            {currentPost.data.link ? (
              /* 外部链接课业笔记渲染 (飞书等) */
              <div className="writing-note-external">
                <div className="writing-note-external__box">
                  <span className="writing-note-external__icon">📋</span>
                  <h3>外部使命数据源托管</h3>
                  <p>该课业笔记与大纲托管于飞书云文档平台，点击下方按钮将脱离系统沙盒启动外部使命阅览器。</p>
                  <a 
                    href={currentPost.data.link} 
                    target="_blank" 
                    rel="noreferrer" 
                    className="writing-note-launch-btn"
                  >
                    🚀 LAUNCH MISSION (进入文档)
                  </a>
                </div>
              </div>
            ) : currentPostLoadFailed ? (
              <div className="writing-article-state writing-article-state--error" role="alert">
                <span className="writing-article-state__icon" aria-hidden="true">!</span>
                <h3>正文加载失败</h3>
                <p>{onlineArticles ? '暂时无法获取正文，也没有可用的离线副本。联网后可以重试。' : '网络暂时不可用，或正文文件尚未生成。'}</p>
                <button
                  type="button"
                  onClick={() => {
                    setBodyLoadState({ postId: currentPost.id, status: 'loading' });
                    setBodyRetryKey(key => key + 1);
                  }}
                >
                  重新加载
                </button>
              </div>
            ) : currentPostBody === undefined ? (
              <div className="writing-article-state" role="status" aria-live="polite">
                <span className="writing-article-state__spinner" aria-hidden="true" />
                <p>正在加载正文…</p>
              </div>
            ) : (
              /* 普通本地 MD / HTML 渲染 */
              <article 
                className="writing-article-body markdown-body" 
                dangerouslySetInnerHTML={{ __html: renderedHTML }}
              />
            )}
          </div>
        ) : (
          /* ===== 未选中文章的欢迎终端屏 ===== */
          <div className="writing-welcome-screen">
            <div className="writing-welcome-terminal">
              <div className="terminal-header">
                <span className="terminal-dot red"></span>
                <span className="terminal-dot yellow"></span>
                <span className="terminal-dot green"></span>
                <span className="terminal-title">mission_control.sh</span>
              </div>
              <div className="terminal-body">
                <p className="term-prompt">&gt; LOADING WRITING ARCHIVES...</p>
                <p className="term-success">SUCCESS: {posts.length} ARCHIVES LOADED.</p>
                <p className="term-text">------------------------------------------------</p>
                <p className="term-text">ShimmerOS 知识库终端控制台 v3.0</p>
                <p className="term-text">类别分布:</p>
                <p className="term-text">  - 💻 技术成长 (TECH): {posts.filter(p => p.data.category === 'tech').length} 篇</p>
                <p className="term-text">  - 🌿 日常思考 (LIFE): {posts.filter(p => p.data.category === 'life').length} 篇</p>
                <p className="term-text">  - ⚡ 项目竞赛 (PROJ): {posts.filter(p => p.data.category === 'project').length} 篇</p>
                <p className="term-text">  - 📝 课业笔记 (NOTE): {posts.filter(p => p.data.category === 'note').length} 篇</p>
                <p className="term-text">------------------------------------------------</p>
                <p className="term-prompt">&gt; SELECT A MISSION FROM THE SIDEBAR TO BEGIN.</p>
                <span className="term-cursor">_</span>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
