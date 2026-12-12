import type { Metadata } from "next";
import "@fontsource-variable/inter/index.css";
import "./globals.css";
import "./dashboard.css";
import "./components.css";
import "./mobile.css";

export const metadata: Metadata = {
  title: "Ultimate · Центр автоматизации",
  description: "Запуск процессов n8n, контроль решений ИИ и история исполнений.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{__html: `try{const t=localStorage.getItem('ultimate.theme');if(t==='dark'||t==='light')document.documentElement.dataset.theme=t;}catch{}`}} />
        {children}
      </body>
    </html>
  );
}
