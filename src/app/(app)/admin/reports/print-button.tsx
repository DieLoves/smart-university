"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

/** «Печать / PDF»: системный диалог печати; меню, фильтры и кнопки скрывает print-CSS. */
export function PrintButton() {
  return (
    <Button type="button" variant="outline" className="h-9" onClick={() => window.print()}>
      <Printer aria-hidden />
      Печать / PDF
    </Button>
  );
}
