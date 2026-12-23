// =============================================================
// HomeScreen — 홈 탭 본문 (헤더·하트 경고·탭바는 App.tsx 가 그린다)
//
// 토스 앱처럼 "한 화면에 한 가지"만:
//   ① 3D 고양이 — 가운데 크게 (탭·드래그·꾹 눌러 쓰다듬기) + 간식·놀기·잠자기 버튼
//   ② 난이도 카드 — 칩 한 줄 (.glass 글래스모피즘, 뒤에 옅은 색 번짐을 깐다)
//   ③ 맨 아래 버튼 줄 — [시작 버튼][📚 복습 아이콘]
// 예전 카드들(퀘스트 밈·버디·미션·실무·복습·운세·트랙)은 홈에서 뺐다. 파일은 남아 있다.
// 복습 아이콘은 "무엇을 틀렸나" 목록(ReviewZone)을 먼저 띄우고, 거기서 복습을 시작한다.
// 복습 아이콘은 밀린 복습이 없으면 흐리게 꺼진다(개수 배지는 있을 때만).
// =============================================================

import { useState } from "react";
import { DAILY_GOAL, useStudyStore } from "../store/useStudyStore";
import { MascotStage } from "./MascotStage";
import { ReviewZone } from "./ReviewZone";
import { LevelPicker } from "./TrackPicker";

export function HomeScreen() {
  const count = useStudyStore((s) => s.getTodayCount());
  const startToday = useStudyStore((s) => s.startToday);
  const reviewCount = useStudyStore((s) => s.getReviewCount());
  const [reviewOpen, setReviewOpen] = useState(false); // 복습 존(틀린 문제 목록)

  const isDone = count >= DAILY_GOAL;
  const left = DAILY_GOAL - count;
  const cta = isDone ? "한 판 더 풀기" : count > 0 ? `이어서 풀기 (${left}개 남음)` : `오늘의 ${DAILY_GOAL}문제 풀기`;

  return (
    <>
      {/* 유리 카드가 비쳐 보이도록 뒤에 깔리는 옅은 색 번짐(장식) */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(circle_at_15%_70%,#FBCFE8_0,transparent_45%),radial-gradient(circle_at_85%_85%,#BFDBFE_0,transparent_45%),radial-gradient(circle_at_70%_30%,#FDE68A55_0,transparent_40%)]"
      />
      <MascotStage />

      <section aria-label="난이도" className="rounded-3xl p-5 glass">
        <h2 className="mb-3 text-base font-bold text-ink-900">난이도</h2>
        <LevelPicker />
      </section>

      {/* 맨 아래: 시작 버튼 + 오른쪽 복습 아이콘 버튼 (카드 밖) */}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={startToday}
          className="min-h-14 flex-1 rounded-2xl bg-duo-green px-4 text-base font-bold text-white transition-transform active:scale-[0.98]"
        >
          {cta}
        </button>
        <button
          type="button"
          onClick={() => setReviewOpen(true)}
          disabled={reviewCount === 0}
          aria-label={`복습하기 (${reviewCount}개)`}
          title="복습하기"
          className="relative flex min-h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-2xl glass transition-transform active:scale-95 disabled:opacity-40"
        >
          <span aria-hidden>📚</span>
          {reviewCount > 0 && (
            <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-duo-red px-1 text-center font-round text-xs font-bold leading-5 text-white">
              {reviewCount}
            </span>
          )}
        </button>
      </div>
      {reviewOpen && <ReviewZone onClose={() => setReviewOpen(false)} />}
    </>
  );
}
