/* Contrato común de proveedores de IA. Añadir Gemini o Mistral consiste en
   implementar esta interfaz y registrarlo; la lógica de cv-process no cambia. */

export interface ExperienceItem {
  company: string;
  position: string;
  period: string;
  responsibilities: string;
  activities: string;
  tools: string[];
}

export interface EducationItem {
  institution: string;
  program: string;
  level: string;
  period: string;
}

export interface Skills {
  technical: string[];
  tools: string[];
  administrative: string[];
  operational: string[];
  other: string[];
}

export interface AdditionalInfo {
  languages: string[];
  certifications: string[];
  courses: string[];
  availability: string;
  notes: string[];
}

export interface CvAnalysis {
  candidateName: string | null;
  summary: string;
  experience: ExperienceItem[];
  education: EducationItem[];
  skills: Skills;
  additional: AdditionalInfo;
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface AiResult {
  analysis: CvAnalysis;
  usage: AiUsage;
  model: string;
}

export interface AiProvider {
  id: string;
  model: string;
  analyze(text: string): Promise<AiResult>;
}
