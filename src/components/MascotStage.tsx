// =============================================================
// MascotStage — 홈 맨 위의 살아 있는 3D 고양이
//
// 고양이 본체는 mascot.html(별도 페이지)이고 여기선 iframe 으로 띄우기만 한다.
// 왜 iframe?
// - three.js 가 앱 본 번들에 섞이지 않는다 → 다른 탭 첫 로딩이 느려지지 않는다.
// - 원래 다른 앱(WebView)용으로 만든 고양이 코드를 거의 그대로 쓸 수 있다.
// 탭하면 움찔, 끌면 고개 돌림, 길게 누르면 쓰다듬기 — 전부 iframe 안에서 처리한다.
// 화면이 가려지면(visibilitychange) iframe 이 스스로 멈추고, 홈 탭을 떠나면 언마운트돼 사라진다.
// 로딩 중엔 투명하게 비어 있다가 고양이가 그려지면 나타난다 (별도 대체 이미지 없음).
//
// "크게" 버튼 → 화면 전체 고양이 키우기 화면(PetRoom).
// iframe 이 터치를 다 가져가서 고양이 자체를 눌러 여는 건 불가능 → 모서리 버튼으로 연다.
// 크게 보는 동안엔 작은 고양이를 내린다 — WebGL 화면 두 개를 동시에 돌리면 폰이 버거워서.
// =============================================================

import { useState } from "react";

import { useBack } from "../utils/useBack";
import { PetRoom } from "./PetRoom";

const SRC = `${import.meta.env.BASE_URL}mascot.html`;

export function MascotStage() {
  const [big, setBig] = useState(false);
  useBack(() => setBig(false), big); // 안드로이드 뒤로가기 = 닫기

  if (big) return <PetRoom onClose={() => setBig(false)} />;

  return (
    <div className="relative">
      <iframe
        src={SRC}
        title="마스코트 고양이 — 눌러 보거나 길게 눌러 쓰다듬어 보세요"
        // 장식이라 키보드 탭 순서에선 뺀다 (손가락으로만 노는 공간)
        tabIndex={-1}
        className="block h-[180px] w-full border-0 bg-transparent"
      />
      <button
        type="button"
        onClick={() => setBig(true)}
        aria-label="고양이 크게 보기"
        className="absolute right-0 top-0 rounded-full border border-ink-200 bg-white/80 px-2.5 py-1 text-xs font-bold text-ink-700 active:bg-ink-100"
      >
        ⤢ 크게
      </button>
    </div>
  );
}
