export interface GuideCategory {
  id: string;
  name: string;
  intro: string;
}

export const GUIDE_CATEGORIES: GuideCategory[] = [
  {
    id: 'watch',
    name: '看视频学英语',
    intro:
      '动画片、美剧、短视频都能拿来学英语，前提是看的方法对。这个分类讲片单怎么选、字幕怎么用、看的时候怎么练，让看剧的时间不白花。',
  },
  {
    id: 'methods',
    name: '学习方法',
    intro:
      '不讲大道理，只讲能每天执行的做法：零基础从哪里起步、跟读怎么练、单词怎么记。方法不在多，挑适合自己的坚持下去最重要。',
  },
];

export const guideCategoryById = (id: string): GuideCategory | undefined =>
  GUIDE_CATEGORIES.find((c) => c.id === id);
