// src/store/content.ts
// 内容联动状态 — 跨窗口标签/技能/搜索协调
import { create } from 'zustand';
import { fetchPublishedPosts, usesOnlinePosts } from '../lib/post-source';

export interface PostItem {
  id: string;
  slug: string;
  data: {
    title: string;
    date: string;
    category: 'tech' | 'life' | 'project' | 'note';
    summary?: string;
    tags: string[];
    link?: string;
    status?: 'IN-PROGRESS' | 'COMPLETED' | 'STANDBY';
  };
}

interface ContentState {
  // 文章和笔记
  posts: PostItem[];
  setPosts: (posts: PostItem[]) => void;
  postSyncStatus: 'bundled' | 'syncing' | 'online' | 'offline';
  postRefreshVersion: number;
  refreshPosts: () => Promise<void>;
  activePostId: string | null;
  setActivePostId: (id: string | null) => void;

  // 标签联动
  activeTag: string | null;
  setActiveTag: (tag: string | null) => void;

  // 技能节点联动
  activeSkillId: string | null;
  setActiveSkillId: (id: string | null) => void;

  // 全局 Spotlight 搜索
  spotlightOpen: boolean;
  spotlightQuery: string;
  openSpotlight:  () => void;
  closeSpotlight: () => void;
  setSpotlightQuery: (q: string) => void;

  // 阅读历史（最近5篇）
  readingHistory: string[];
  pushReading: (articleId: string) => void;
}

export const useContentStore = create<ContentState>()((set, get) => ({
  posts: [],
  postSyncStatus: 'bundled',
  postRefreshVersion: 0,
  activePostId: null,
  activeTag:     null,
  activeSkillId: null,
  spotlightOpen:  false,
  spotlightQuery: '',
  readingHistory: [],

  setPosts: (posts) => set({ posts }),
  refreshPosts: async () => {
    if (!usesOnlinePosts() || get().postSyncStatus === 'syncing') return;
    set({ postSyncStatus: 'syncing' });
    try {
      const posts = await fetchPublishedPosts();
      set(state => ({
        posts,
        activePostId: posts.some(post => post.id === state.activePostId) ? state.activePostId : null,
        postSyncStatus: 'online',
        postRefreshVersion: state.postRefreshVersion + 1,
      }));
    } catch {
      set(state => ({ postSyncStatus: 'offline', postRefreshVersion: state.postRefreshVersion + 1 }));
    }
  },
  setActivePostId: (id) => set({ activePostId: id }),
  setActiveTag: (tag) => set({ activeTag: tag }),
  setActiveSkillId: (id) => set({ activeSkillId: id }),

  openSpotlight:  () => set({ spotlightOpen: true,  spotlightQuery: '' }),
  closeSpotlight: () => set({ spotlightOpen: false, spotlightQuery: '' }),
  setSpotlightQuery: (q) => set({ spotlightQuery: q }),

  pushReading: (articleId) => {
    const history = [articleId, ...get().readingHistory.filter(id => id !== articleId)].slice(0, 5);
    set({ readingHistory: history });
  },
}));
