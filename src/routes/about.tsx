import { Title } from "@solidjs/meta";

export default function AboutPage() {
  return (
    <main class="mx-auto w-full max-w-4xl space-y-4 px-4 py-6">
      <Title>About — Driftwood</Title>
      <section class="prose prose-sm">
        <h2 class="text-lg font-semibold">Driftwood（漂木）</h2>
        <p class="text-sm leading-relaxed">
          A non-profit, neutral archive of posts from closed platforms. Paste a link; the text and
          media are copied to Cloudflare storage and shown on this public timeline, worldwide, for
          as long as it stands. No accounts, no ads, no ranking.
        </p>
        <p class="text-sm leading-relaxed opacity-70">
          非盈利、中立的内容存档站：粘贴一条封闭平台的帖子链接，文本与媒体被转储到 Cloudflare
          存储，在公开时间线上全球可读。无账号、无广告、无排序。
        </p>
      </section>
    </main>
  );
}
