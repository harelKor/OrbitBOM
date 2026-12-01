import { notFound } from "next/navigation";
import { TutorialArticle } from "@/components/tutorials/TutorialArticle";
import { requireMember } from "@/lib/auth";
import { tutorialBySlug } from "@/lib/tutorials";
import { currentRobotId } from "../../robot";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const t = tutorialBySlug((await params).slug);
  return { title: t ? `${t.title} · Tutorials` : "Tutorials" };
}

export default async function TutorialPage({ params }: { params: Promise<{ category: string; slug: string }> }) {
  await requireMember();
  const { category, slug } = await params;
  const t = tutorialBySlug(slug);
  if (!t || t.category !== category) notFound();
  return <TutorialArticle t={t} robotId={await currentRobotId()} />;
}
