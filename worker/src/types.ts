export type Category = { id: string; name: string; description: string };

export type TrainingEvent = {
  date: string;
  mode: string;
  startTime: string;
  endTime: string;
  status: string;
};

export type Training = {
  id: string;
  slug: string;
  title: string;
  shortTitle: string;
  description: string;
  longDescription: string;
  category: string;
  categoryName: string;
  extraCategories: string[];
  topic: string;
  level: string;
  duration: string;
  deliveryModes: string[];
  price: string;
  courseCode: string;
  certification: string;
  targetAudience: string;
  prerequisites: string;
  learningOutcomes: string[];
  topics: string[];
  agenda: { time: string; topic: string; description: string }[];
  modules: { title: string; intro: string; items: string[]; example: string }[];
  materials: string[];
  faq: { question: string; answer: string }[];
  events: TrainingEvent[];
  relatedArticles: string[];
  url: string;
};

export type Article = {
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  tags: string[];
  publishedDate: string;
  modifiedDate: string;
  readTime: string;
  author: string;
  url: string;
  pdfUrl?: string;
  relatedTrainings: string[];
  markdown: string;
};

export type Content = {
  generatedAt: string;
  siteUrl: string;
  trainingCategories: Category[];
  articleCategories: Category[];
  trainings: Training[];
  articles: Article[];
};
