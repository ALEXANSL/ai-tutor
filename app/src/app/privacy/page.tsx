import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";

export const metadata: Metadata = {
  title: "Privacy Policy · AI-TUTOR",
  description: "How AI-TUTOR (aitutorua.com) handles data, including data from YouTube API Services.",
  robots: { index: true, follow: true },
  alternates: { canonical: "https://aitutorua.com/privacy" },
};

/** D-249: public privacy policy (required by YouTube API Services Developer Policies, section III.A). */
export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="21 December 2026">
      <h2>Who we are</h2>
      <p>
        AI-TUTOR (aitutorua.com) is a non-commercial family project run by one private person, a parent in Ukraine.
        The app prepares narrated video lessons for his own child and, through the YouTube channels
        <a href="https://www.youtube.com/@AI-TUTOR-UA"> @AI-TUTOR-UA</a> (lessons for children) and
        <a href="https://www.youtube.com/@AI-TUTOR-EDU"> @AI-TUTOR-EDU</a> (AI courses for adults), shares them for free with
        Ukrainian children and adults around the world. The app itself is private: only members of the owner&apos;s family can sign in.
        We do not sell anything and do not show ads in the app.
      </p>

      <h2>YouTube API Services</h2>
      <p>
        AI-TUTOR uses YouTube API Services only to manage the owner&apos;s own YouTube channels: upload finished lesson videos,
        set their titles, descriptions, thumbnails and captions, mark them as made for kids, sort them into playlists and keep
        the channel page tidy. It never reads, collects or changes anything on other people&apos;s channels.
      </p>
      <p>
        By using these features you agree to the <a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a>.
        Google&apos;s handling of data is described in the <a href="https://policies.google.com/privacy">Google Privacy Policy</a>.
      </p>

      <h2>What data we access, use and store</h2>
      <ul>
        <li>Google sign-in: the e-mail address of a family member, used only to let that person into the app.</li>
        <li>YouTube (after the channel owner connects a channel in the app&apos;s settings): an OAuth refresh token, the channel ID,
          title and handle, and the IDs, titles, descriptions, privacy status and playlists of videos on that channel.
          The refresh token is stored encrypted (AES-256-GCM).</li>
        <li>Google Drive (only if the owner connects it): files he chooses, used as study materials for lessons.</li>
        <li>Lesson content created in the app (texts, slides, narration, videos) and the child&apos;s study progress.</li>
      </ul>
      <p>
        We use this data only to run the app for the family and to publish the family&apos;s own lessons. We do not use it for
        advertising, profiling or any other purpose, and we do not sell or share it with third parties, except the service
        providers that run the app: Supabase (database and file storage), Vercel (hosting) and paid AI providers
        (OpenAI, Anthropic, Google Gemini, ElevenLabs) that receive lesson topics and texts to write and narrate lessons.
        No YouTube data and no child&apos;s name is sent to AI providers.
      </p>

      <h2>Children</h2>
      <p>
        Videos for children are uploaded as &quot;made for kids&quot;. Children do not give any personal data to the YouTube
        channels through this app. Inside the app the child&apos;s data is kept to a minimum and is visible only to the parent.
      </p>

      <h2>Cookies and analytics</h2>
      <p>
        The app uses a sign-in cookie. The public home page counts visits with Vercel Web Analytics, which does not use
        cookies and does not identify visitors.
      </p>

      <h2>How long we keep data and how to delete it</h2>
      <p>
        Data is kept while the family uses the app. The channel owner can disconnect YouTube at any time in the app
        (Settings → YouTube); this deletes the stored token. Access can also be revoked on the Google security settings
        page: <a href="https://security.google.com/settings/security/permissions">https://security.google.com/settings/security/permissions</a>.
        After access is revoked or the channel is disconnected, stored YouTube data is deleted within 30 days.
        To ask for deletion of any data, write to the e-mail below.
      </p>

      <h2>Українською коротко</h2>
      <p>
        AI-TUTOR — некомерційний сімейний проєкт. Застосунок закритий (лише для родини власника). Через YouTube API він
        працює тільки з власними каналами @AI-TUTOR-UA та @AI-TUTOR-EDU: завантажує уроки, оновлює назви, описи, обкладинки,
        субтитри й плейлисти. Ми не продаємо й не передаємо дані, не показуємо рекламу. Ключ доступу до YouTube зберігається
        зашифрованим; відключити YouTube можна в налаштуваннях застосунку або на сторінці безпеки Google — тоді дані
        видаляються протягом 30 днів.
      </p>
    </LegalPage>
  );
}
