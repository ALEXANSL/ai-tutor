import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";

export const metadata: Metadata = {
  title: "Terms of Service · AI-TUTOR",
  description: "Terms of use of AI-TUTOR (aitutorua.com).",
  robots: { index: true, follow: true },
  alternates: { canonical: "https://aitutorua.com/terms" },
};

/** D-249: public terms page for the YouTube API audit and the OAuth consent screen. */
export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" updated="21 December 2026">
      <h2>The service</h2>
      <p>
        AI-TUTOR (aitutorua.com) is a free, non-commercial family project. The app is private: only members of the
        owner&apos;s family can sign in. Lessons made in it are shared for free on the YouTube channels @AI-TUTOR-UA and
        @AI-TUTOR-EDU.
      </p>
      <h2>YouTube</h2>
      <p>
        Features that work with YouTube use YouTube API Services. By using them you agree to the
        <a href="https://www.youtube.com/t/terms"> YouTube Terms of Service</a>. See also our <a href="/privacy">Privacy Policy</a>
        and the <a href="https://policies.google.com/privacy">Google Privacy Policy</a>.
      </p>
      <h2>Content</h2>
      <p>
        Lessons are prepared with the help of AI and checked before publishing, but they may still contain mistakes.
        If you notice one, please write to us and we will fix it.
      </p>
      <h2>No warranty</h2>
      <p>The service is provided free of charge and &quot;as is&quot;, without any warranty.</p>
      <h2>Українською коротко</h2>
      <p>
        AI-TUTOR — безкоштовний некомерційний сімейний проєкт. Функції YouTube працюють через YouTube API Services, і
        користуючись ними, ви погоджуєтеся з Умовами використання YouTube. Уроки готуються за допомогою ШІ й перевіряються,
        але можуть містити помилки — напишіть нам, і ми виправимо.
      </p>
    </LegalPage>
  );
}
