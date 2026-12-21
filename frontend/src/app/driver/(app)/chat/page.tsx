'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** The chat is a floating window on every driver page now; an old /driver/chat link goes to the trip list. */
export default function DriverChatPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/driver');
  }, [router]);
  return null;
}
