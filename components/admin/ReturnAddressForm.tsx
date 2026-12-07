"use client";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useEffect, useState } from "react";

type ReturnAddress = {
  retourNom: string;
  retourAd1: string;
  retourAd2: string;
  retourCp: string;
  retourVille: string;
};

const EMPTY: ReturnAddress = { retourNom: "", retourAd1: "", retourAd2: "", retourCp: "", retourVille: "" };

const FIELDS: { key: keyof ReturnAddress; label: string; placeholder: string }[] = [
  { key: "retourNom", label: "Nom", placeholder: "Raison sociale ou nom du destinataire" },
  { key: "retourAd1", label: "Adresse ligne 1", placeholder: "N° et voie" },
  { key: "retourAd2", label: "Adresse ligne 2", placeholder: "Complément (bâtiment, BP…)" },
  { key: "retourCp", label: "Code postal", placeholder: "97100" },
  { key: "retourVille", label: "Ville", placeholder: "Basse-Terre" },
];

interface Props {
  tenantSubdomain: string;
  /** SUPERADMIN sur le tenant admin : peut choisir le client */
  canChooseTenant: boolean;
}

export default function ReturnAddressForm({ tenantSubdomain, canChooseTenant }: Props) {
  const [tenants, setTenants] = useState<string[]>([]);
  const [target, setTarget] = useState<string>(canChooseTenant ? "" : tenantSubdomain);
  const [tenantName, setTenantName] = useState("");
  const [form, setForm] = useState<ReturnAddress>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!canChooseTenant) return;
    fetch("/api/tenant/list")
      .then((r) => r.json())
      .then((d) => setTenants((d.tenants ?? []).filter((t: string) => t !== "admin").sort()))
      .catch(() => setTenants([]));
  }, [canChooseTenant]);

  useEffect(() => {
    if (!target) return;
    setLoading(true);
    setMessage(null);
    fetch(`/api/admin/return-address?tenant=${encodeURIComponent(target)}`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || `Erreur HTTP ${r.status}`);
        setTenantName(d.name);
        setForm({
          retourNom: d.retourNom ?? "",
          retourAd1: d.retourAd1 ?? "",
          retourAd2: d.retourAd2 ?? "",
          retourCp: d.retourCp ?? "",
          retourVille: d.retourVille ?? "",
        });
      })
      .catch((e) => setMessage({ type: "error", text: e.message }))
      .finally(() => setLoading(false));
  }, [target]);

  const handleSave = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const r = await fetch(`/api/admin/return-address?tenant=${encodeURIComponent(target)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `Erreur HTTP ${r.status}`);
      setMessage({ type: "ok", text: "Adresse retour enregistrée." });
    } catch (e: any) {
      setMessage({ type: "error", text: e.message || "Erreur lors de l'enregistrement" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="p-6 space-y-6 max-w-2xl">
      <div>
        <h2 className="text-lg font-semibold">Adresse Retour</h2>
        <p className="text-sm text-muted-foreground">
          Adresse de retour des avis de réception (AR) pour les envois recommandés.
        </p>
      </div>

      {canChooseTenant && (
        <div className="space-y-2">
          <Label>Client</Label>
          <Select value={target} onValueChange={setTarget}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Sélectionnez un client" />
            </SelectTrigger>
            <SelectContent>
              {tenants.map((t) => (
                <SelectItem key={t} value={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {target && (
        loading ? (
          <p className="text-sm text-muted-foreground">Chargement…</p>
        ) : (
          <div className="space-y-4">
            {tenantName && (
              <p className="text-sm">
                Client : <span className="font-medium">{tenantName}</span>
              </p>
            )}
            {FIELDS.map((f) => (
              <div key={f.key} className="space-y-1">
                <Label htmlFor={f.key}>{f.label}</Label>
                <Input
                  id={f.key}
                  value={form[f.key]}
                  maxLength={100}
                  placeholder={f.placeholder}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                />
              </div>
            ))}
            <div className="flex items-center gap-4">
              <Button onClick={handleSave} disabled={saving}>
                {saving ? "Enregistrement…" : "Enregistrer"}
              </Button>
              {message && (
                <p className={message.type === "ok" ? "text-sm text-green-600" : "text-sm text-destructive"}>
                  {message.text}
                </p>
              )}
            </div>
          </div>
        )
      )}
    </Card>
  );
}
