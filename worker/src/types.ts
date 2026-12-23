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

export type Option = { id: string; label: string };

export type CopilotLicense = { id: string; label: string; text: string };

// Eén prompt uit de Copilot-promptbibliotheek. Invulvelden ({{Label|voorbeeld}} op de site) staan
// in `prompt` als [Label, bijv. voorbeeld].
export type CopilotPrompt = {
  id: string;
  title: string;
  app: string;
  license: string;
  level: string;
  tasks: string[];
  roles: string[];
  sectors: string[];
  prompt: string;
  why: string;
  followUps: string[];
  check: string;
  data?: string;
  note?: string;
  url: string;
};

export type PromptLibrary = {
  url: string;
  // Datum waarop de licentieteksten op Microsoft Learn zijn gecontroleerd.
  checkedDate: string;
  apps: Option[];
  roles: Option[];
  sectors: Option[];
  tasks: Option[];
  levels: Option[];
  licenses: CopilotLicense[];
  licenseSources: { label: string; href: string }[];
  prompts: CopilotPrompt[];
};

// Een Microsoft- of GitHub-examen zoals op /microsoft-examens/ en /github-examens/.
export type ExamInfo = {
  code: string;
  name: string;
  certification: string;
  provider: string;
  level: string;
  skillsDate: string;
  lastChecked: string;
  intro: string;
  about: string[];
  facts: [string, string][];
  domains: { name: string; weight: string; summary: string }[];
  audience: string[];
  preparation: { title: string; text: string; url: string }[];
  studyGuideUrl: string;
  certificationUrl: string;
  trainings: string[];
  relatedArticles: string[];
  url: string;
  practiceUrl?: string;
  summaryUrl?: string;
  // Eigen bestelpagina voor de examenvoucher (/checkout/examenvoucher/<code>/), alleen als die op de site bestaat.
  voucherUrl?: string;
  // Prijs van de voucher in euro, exclusief btw, uit data/winkel.json.
  voucherPrice?: number;
  // Een examen zonder eigen examenpagina (ITIL 4 Foundation): url is dan het oefenexamen.
  practiceOnly?: boolean;
  // Andere namen waaronder het examen gevonden wordt ("ITIL", "ITIL 4").
  aliases?: string[];
};

export type PracticeQuestion = {
  key: string;
  domain: number;
  stem: string;
  prompt: string;
  selectCount: number;
  options: { id: string; text: string }[];
  correct: string[];
  explain: Record<string, string>;
  rationale: string;
  reading: { title: string; url: string }[];
};

// De openbare oefenvragen van een oefenexamen (/oefenexamens/<slug>/vragen.json op de site).
export type PracticeExam = {
  code: string;
  title: string;
  url: string;
  reviewed: string;
  domains: { id: number; label: string; weight: string }[];
  questions: PracticeQuestion[];
  // Taal van de vragen, alleen als die niet Engels is.
  questionLang?: 'nl';
  // De website heeft geen Skills Check-pagina voor dit examen; de tool skills_check werkt wel.
  noCheckPage?: boolean;
};

export type ExamSummary = {
  code: string;
  title: string;
  url: string;
  examVersion: string;
  reviewedAt: string;
  markdown: string;
};

// De leerpadplanner van /leerpad-op-maat/ (data/leerpad.json op de site): vragen met punten per route.
export type LearningOption = {
  id: string;
  label: string;
  text: string;
  reason: string;
  scores: Record<string, number>;
  audience?: 'self' | 'team';
  onlyFor?: 'self' | 'team';
  level?: number;
  // null: geen voorkeur; ontbreekt: deze optie zegt niets over de lesvorm.
  mode?: string | null;
  withinDays?: number;
  budget?: boolean;
  certificate?: boolean;
};

export type LearningQuestion = { id: string; text: string; teamText: string; options: LearningOption[] };

export type LearningStage = 'start' | 'verdieping' | 'expert';

export type LearningRoute = {
  id: string;
  title: string;
  summary: string;
  // Trainingen als slug; een e-learning vervangt de stap bij leren in eigen tempo.
  steps: { trainingSlug: string; stage: LearningStage; why: string; elearningSlug?: string; elearningWhy?: string }[];
};

export type LearningPaths = { url: string; disclaimer: string; questions: LearningQuestion[]; routes: LearningRoute[] };

export type Content = {
  generatedAt: string;
  siteUrl: string;
  trainingCategories: Category[];
  articleCategories: Category[];
  trainings: Training[];
  articles: Article[];
  promptLibrary: PromptLibrary;
  exams: ExamInfo[];
  practiceExams: PracticeExam[];
  examSummaries: ExamSummary[];
  // Ontbreekt als de site geen leerpadplanner heeft; dan is er geen learning_path.
  learningPaths?: LearningPaths;
};
