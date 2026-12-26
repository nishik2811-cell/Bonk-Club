"use client";
import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";
import { plainPage } from "@/lib/plain-page";

const plain = (e: BeforeSendEvent) => ({ ...e, url: plainPage(e.url) });
export const Count = () => <Analytics beforeSend={plain} />;
