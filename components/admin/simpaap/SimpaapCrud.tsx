"use client";

import { Button } from "@/components/ui/button";
import ReturnAddressForm from "@/components/admin/ReturnAddressForm";
import { useState } from "react";
import AffranchissementsCrud from "./AffranchissementsCrud";
import AffranchissementSpeedsCrud from "./AffranchissementSpeedsCrud";
import EnveloppesCrud from "./EnveloppesCrud";
import PrintOptionsCrud from "./shared/PrintOptionsCrud";

type SubTabType = "colors" | "sides" | "enveloppes" | "speeds" | "affranchissements" | "returnAddress";

interface SubTabConfig {
  id: SubTabType;
  label: string;
  component: "PrintOptionsCrud" | "EnveloppesCrud" | "AffranchissementsCrud" | "AffranchissementSpeedsCrud" | "ReturnAddressForm";
  apiEndpoint?: string;
  hasDescription?: boolean;
}

const SUB_TABS: SubTabConfig[] = [
  { id: "colors", label: "Couleurs", component: "PrintOptionsCrud", apiEndpoint: "/api/print-options/colors", hasDescription: false },
  { id: "sides", label: "Impression", component: "PrintOptionsCrud", apiEndpoint: "/api/print-options/sides", hasDescription: false },
  { id: "enveloppes", label: "Enveloppes", component: "EnveloppesCrud" },
  { id: "speeds", label: "Affranchissements", component: "AffranchissementSpeedsCrud" },
  { id: "affranchissements", label: "Tarifs", component: "AffranchissementsCrud" },
  { id: "returnAddress", label: "Adresse Retour", component: "ReturnAddressForm" },
];

export default function SimpaapCrud() {
  const [activeSubTab, setActiveSubTab] = useState<SubTabType>("colors");

  const currentTabConfig = SUB_TABS.find((t) => t.id === activeSubTab);

  const renderContent = () => {
    if (!currentTabConfig) return null;

    switch (currentTabConfig.component) {
      case "EnveloppesCrud":
        return <EnveloppesCrud />;
      case "AffranchissementSpeedsCrud":
        return <AffranchissementSpeedsCrud />;
      case "AffranchissementsCrud":
        return <AffranchissementsCrud />;
      case "ReturnAddressForm":
        return <ReturnAddressForm tenantSubdomain="admin" canChooseTenant />;
      case "PrintOptionsCrud":
      default:
        return (
          <PrintOptionsCrud
            key={activeSubTab}
            title={currentTabConfig.label}
            apiEndpoint={currentTabConfig.apiEndpoint || ""}
            hasDescription={currentTabConfig.hasDescription}
          />
        );
    }
  };

  return (
    <div className="space-y-6">
      <div className="text-sm text-muted-foreground">
      <h2 className="text-2xl font-semibold text-foreground">Gestion des options d'impression & postales</h2>
        Ces options peuvent ensuite être assignées aux clients via leurs paramètres.
      </div>

      {/* Sub-tabs */}
      <div className="border-b border-border">
        <div className="flex flex-wrap gap-1">
          {SUB_TABS.map((tab) => (
            <Button
              key={tab.id}
              variant={activeSubTab === tab.id ? "secondary" : "ghost"}
              onClick={() => setActiveSubTab(tab.id)}
              className={`rounded-b-none ${
                activeSubTab === tab.id
                  ? "border-b-2 border-primary text-foreground"
                  : "border-b-2 border-transparent text-muted-foreground"
              }`}
              size="sm"
            >
              {tab.label}
            </Button>
          ))}
        </div>
      </div>

      {/* Content */}
      {renderContent()}
    </div>
  );
}
