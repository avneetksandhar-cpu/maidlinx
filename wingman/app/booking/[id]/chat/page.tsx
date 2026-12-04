"use client";

import { useParams } from "next/navigation";
import { useEffect } from "react";

export default function BookingChatPage() {
  const params = useParams();
  const id = String(params.id ?? "");
  useEffect(() => {
    if (id) window.location.replace(`/chat?request=${encodeURIComponent(id)}`);
  }, [id]);
  return <main className="min-h-screen bg-[#050507] px-6 py-16 text-sm text-white">Opening this booking’s chat.</main>;
}
