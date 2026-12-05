import { useCallback, useEffect, useId, useState } from "react";
import { apiFetch } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { CarrierBadge } from "../components/CarrierBadge";
import { useToast } from "../components/ToastProvider";

const INPUT_CLASS =
  "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-2xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20";

const EMPTY_WAREHOUSE_FORM = {
  code: "",
  name: "",
  contact_name: "",
  phone: "",
  address_line1: "",
  address_line2: "",
  city: "",
  state: "",
  postal_code: "",
  country: "US",
  is_default: false,
  is_active: true,
};

const EMPTY_PRESET_FORM = {
  name: "",
  length_cm: "",
  width_cm: "",
  height_cm: "",
  default_weight_kg: "",
  is_active: true,
};

const CANONICAL_ROLE_CODES = ["ADMIN", "MANAGER", "DISPATCHER", "DRIVER", "VIEWER"];

const EMPTY_USER_FORM = {
  full_name: "",
  email: "",
  password: "",
  role: "VIEWER",
};

function ActivePill({ active, trueLabel = "Active", falseLabel = "Inactive" }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${
        active
          ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
          : "bg-slate-100 text-slate-600 ring-slate-200"
      }`}
    >
      {active ? trueLabel : falseLabel}
    </span>
  );
}

function WarehousesTab({ warehouses, isAdmin, onRefresh }) {
  const { showToast } = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_WAREHOUSE_FORM);
  const [saving, setSaving] = useState(false);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_WAREHOUSE_FORM);
    setFormOpen(true);
  };

  const openEdit = (warehouse) => {
    setEditingId(warehouse.id);
    setForm({
      code: warehouse.code,
      name: warehouse.name,
      contact_name: warehouse.contact_name,
      phone: warehouse.phone,
      address_line1: warehouse.address_line1,
      address_line2: warehouse.address_line2 || "",
      city: warehouse.city,
      state: warehouse.state,
      postal_code: warehouse.postal_code,
      country: warehouse.country || "US",
      is_default: Boolean(warehouse.is_default),
      is_active: Boolean(warehouse.is_active),
    });
    setFormOpen(true);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        address_line2: form.address_line2.trim() || null,
      };
      if (editingId) {
        await apiFetch(`/warehouses/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        showToast("Warehouse updated", "success");
      } else {
        await apiFetch("/warehouses", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        showToast("Warehouse created", "success");
      }
      setFormOpen(false);
      setEditingId(null);
      await onRefresh();
    } catch (err) {
      showToast(err?.message || "Failed to save warehouse", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleQuickPatch = async (warehouse, patch, successMsg) => {
    try {
      await apiFetch(`/warehouses/${warehouse.id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      showToast(successMsg, "success");
      await onRefresh();
    } catch (err) {
      showToast(err?.message || "Failed to update warehouse", "error");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Origin Warehouses</h2>
          <p className="text-sm text-slate-600">
            Fulfillment locations used as ship-from addresses on labels.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={openCreate}
            className="rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white shadow-xs hover:bg-indigo-700"
          >
            + Add Warehouse
          </button>
        )}
      </div>

      {isAdmin && formOpen && (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              {editingId ? "Edit Warehouse" : "New Warehouse"}
            </h3>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="text-sm text-slate-500 hover:text-slate-700"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="wh-code" className="block text-xs font-medium text-slate-700">
                Code
              </label>
              <input
                id="wh-code"
                required
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                className={INPUT_CLASS}
                placeholder="WH-WEST"
              />
            </div>
            <div>
              <label htmlFor="wh-name" className="block text-xs font-medium text-slate-700">
                Name
              </label>
              <input
                id="wh-name"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className={INPUT_CLASS}
                placeholder="West Coast Hub"
              />
            </div>
            <div>
              <label htmlFor="wh-contact" className="block text-xs font-medium text-slate-700">
                Contact Name
              </label>
              <input
                id="wh-contact"
                required
                value={form.contact_name}
                onChange={(e) => setForm({ ...form, contact_name: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="wh-phone" className="block text-xs font-medium text-slate-700">
                Phone
              </label>
              <input
                id="wh-phone"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="wh-line1" className="block text-xs font-medium text-slate-700">
                Address Line 1
              </label>
              <input
                id="wh-line1"
                required
                value={form.address_line1}
                onChange={(e) => setForm({ ...form, address_line1: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="wh-line2" className="block text-xs font-medium text-slate-700">
                Address Line 2
              </label>
              <input
                id="wh-line2"
                value={form.address_line2}
                onChange={(e) => setForm({ ...form, address_line2: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="wh-city" className="block text-xs font-medium text-slate-700">
                City
              </label>
              <input
                id="wh-city"
                required
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="wh-state" className="block text-xs font-medium text-slate-700">
                State
              </label>
              <input
                id="wh-state"
                required
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="wh-postal" className="block text-xs font-medium text-slate-700">
                Postal Code
              </label>
              <input
                id="wh-postal"
                required
                value={form.postal_code}
                onChange={(e) => setForm({ ...form, postal_code: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="wh-country" className="block text-xs font-medium text-slate-700">
                Country (2-letter ISO)
              </label>
              <input
                id="wh-country"
                required
                maxLength={2}
                value={form.country}
                onChange={(e) => setForm({ ...form, country: e.target.value.toUpperCase() })}
                className={INPUT_CLASS}
              />
            </div>
            <div className="flex items-center gap-5 pt-5">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={form.is_default}
                  onChange={(e) => setForm({ ...form, is_default: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Default
              </label>
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Active
              </label>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? "Saving..." : editingId ? "Save Warehouse" : "Create Warehouse"}
            </button>
          </div>
        </form>
      )}

      {warehouses.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          No warehouses configured yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {warehouses.map((warehouse) => (
            <div
              key={warehouse.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-2xs"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-800">
                      {warehouse.code}
                    </span>
                    <h3 className="text-sm font-semibold text-slate-900">{warehouse.name}</h3>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {warehouse.is_default && (
                      <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700 ring-1 ring-inset ring-indigo-200">
                        Default
                      </span>
                    )}
                    <ActivePill active={warehouse.is_active} />
                  </div>
                </div>
                <div className="mt-3 space-y-1 text-sm text-slate-600">
                  <div>
                    {warehouse.contact_name} · {warehouse.phone}
                  </div>
                  <div>
                    {warehouse.address_line1}
                    {warehouse.address_line2 ? `, ${warehouse.address_line2}` : ""}
                  </div>
                  <div>
                    {warehouse.city}, {warehouse.state} {warehouse.postal_code} ({warehouse.country})
                  </div>
                </div>
              </div>

              {isAdmin && (
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => openEdit(warehouse)}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Edit
                  </button>
                  {!warehouse.is_default && (
                    <button
                      type="button"
                      onClick={() =>
                        handleQuickPatch(warehouse, { is_default: true }, "Default warehouse updated")
                      }
                      className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                    >
                      Set Default
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      handleQuickPatch(
                        warehouse,
                        { is_active: !warehouse.is_active },
                        warehouse.is_active ? "Warehouse deactivated" : "Warehouse activated"
                      )
                    }
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {warehouse.is_active ? "Deactivate" : "Activate"}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ParcelPresetsTab({ presets, isAdmin, onRefresh }) {
  const { showToast } = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_PRESET_FORM);
  const [saving, setSaving] = useState(false);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_PRESET_FORM);
    setFormOpen(true);
  };

  const openEdit = (preset) => {
    setEditingId(preset.id);
    setForm({
      name: preset.name,
      length_cm: String(preset.length_cm),
      width_cm: String(preset.width_cm),
      height_cm: String(preset.height_cm),
      default_weight_kg: String(preset.default_weight_kg),
      is_active: Boolean(preset.is_active),
    });
    setFormOpen(true);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        length_cm: Number(form.length_cm),
        width_cm: Number(form.width_cm),
        height_cm: Number(form.height_cm),
        default_weight_kg: Number(form.default_weight_kg),
        is_active: form.is_active,
      };
      if (editingId) {
        await apiFetch(`/parcel-presets/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        showToast("Parcel preset updated", "success");
      } else {
        await apiFetch("/parcel-presets", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        showToast("Parcel preset created", "success");
      }
      setFormOpen(false);
      setEditingId(null);
      await onRefresh();
    } catch (err) {
      showToast(err?.message || "Failed to save parcel preset", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (preset) => {
    try {
      await apiFetch(`/parcel-presets/${preset.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !preset.is_active }),
      });
      showToast(
        preset.is_active ? "Parcel preset deactivated" : "Parcel preset activated",
        "success"
      );
      await onRefresh();
    } catch (err) {
      showToast(err?.message || "Failed to update parcel preset", "error");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Parcel Presets</h2>
          <p className="text-sm text-slate-600">
            Standard box dimensions and weights for rapid shipment creation.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={openCreate}
            className="rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white shadow-xs hover:bg-indigo-700"
          >
            + Add Preset
          </button>
        )}
      </div>

      {isAdmin && formOpen && (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              {editingId ? "Edit Parcel Preset" : "New Parcel Preset"}
            </h3>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="text-sm text-slate-500 hover:text-slate-700"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="lg:col-span-2">
              <label htmlFor="preset-name" className="block text-xs font-medium text-slate-700">
                Preset Name
              </label>
              <input
                id="preset-name"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className={INPUT_CLASS}
                placeholder="Medium Box"
              />
            </div>
            <div>
              <label htmlFor="preset-length" className="block text-xs font-medium text-slate-700">
                Length (cm)
              </label>
              <input
                id="preset-length"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={form.length_cm}
                onChange={(e) => setForm({ ...form, length_cm: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="preset-width" className="block text-xs font-medium text-slate-700">
                Width (cm)
              </label>
              <input
                id="preset-width"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={form.width_cm}
                onChange={(e) => setForm({ ...form, width_cm: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="preset-height" className="block text-xs font-medium text-slate-700">
                Height (cm)
              </label>
              <input
                id="preset-height"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={form.height_cm}
                onChange={(e) => setForm({ ...form, height_cm: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="preset-weight" className="block text-xs font-medium text-slate-700">
                Default Weight (kg)
              </label>
              <input
                id="preset-weight"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={form.default_weight_kg}
                onChange={(e) => setForm({ ...form, default_weight_kg: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
            <div className="flex items-center pt-5">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Active
              </label>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? "Saving..." : editingId ? "Save Preset" : "Create Preset"}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Dimensions (L × W × H)</th>
              <th className="px-4 py-3">Default Weight</th>
              <th className="px-4 py-3">Status</th>
              {isAdmin && <th className="px-4 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {presets.map((preset) => (
              <tr key={preset.id} className="hover:bg-slate-50/70">
                <td className="px-4 py-3 font-medium text-slate-900">{preset.name}</td>
                <td className="px-4 py-3 text-slate-600">
                  {preset.length_cm} × {preset.width_cm} × {preset.height_cm} cm
                </td>
                <td className="px-4 py-3 text-slate-600">{preset.default_weight_kg} kg</td>
                <td className="px-4 py-3">
                  <ActivePill active={preset.is_active} />
                </td>
                {isAdmin && (
                  <td className="px-4 py-3 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => openEdit(preset)}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleActive(preset)}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {preset.is_active ? "Deactivate" : "Activate"}
                    </button>
                  </td>
                )}
              </tr>
            ))}
            {presets.length === 0 && (
              <tr>
                <td colSpan={isAdmin ? 5 : 4} className="px-4 py-8 text-center text-slate-500">
                  No parcel presets configured.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CarriersTab({ carriers, isAdmin, onRefresh }) {
  const { showToast } = useToast();
  const [drafts, setDrafts] = useState({});
  const [savingCode, setSavingCode] = useState(null);

  useEffect(() => {
    const initial = {};
    for (const carrier of carriers) {
      initial[carrier.code] = {
        is_enabled: Boolean(carrier.is_enabled),
        rate_multiplier: String(carrier.rate_multiplier),
      };
    }
    setDrafts(initial);
  }, [carriers]);

  const handleSave = async (code) => {
    const draft = drafts[code];
    if (!draft) return;
    const multiplier = Number(draft.rate_multiplier);
    if (!Number.isFinite(multiplier) || multiplier <= 0 || multiplier > 10) {
      showToast("Rate multiplier must be between 0.01 and 10.00", "error");
      return;
    }

    setSavingCode(code);
    try {
      await apiFetch(`/carriers/${code}`, {
        method: "PATCH",
        body: JSON.stringify({
          is_enabled: draft.is_enabled,
          rate_multiplier: multiplier,
        }),
      });
      showToast("Carrier settings updated", "success");
      await onRefresh();
    } catch (err) {
      showToast(err?.message || "Failed to update carrier settings", "error");
    } finally {
      setSavingCode(null);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold text-slate-900">Carriers</h2>
        <p className="text-sm text-slate-600">
          Carrier adapter availability and rate multiplier configuration.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {carriers.map((carrier) => {
          const draft = drafts[carrier.code] || {
            is_enabled: Boolean(carrier.is_enabled),
            rate_multiplier: String(carrier.rate_multiplier),
          };
          return (
            <div
              key={carrier.code}
              data-testid={`carrier-card-${carrier.code}`}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-2xs"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <CarrierBadge carrierCode={carrier.code} />
                  <ActivePill
                    active={carrier.is_enabled}
                    trueLabel="Enabled"
                    falseLabel="Disabled"
                  />
                </div>
                <h3 className="mt-3 text-sm font-semibold text-slate-900">
                  {carrier.display_name}
                </h3>

                {isAdmin ? (
                  <div className="mt-4 space-y-3">
                    <label className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                      <span>Enabled</span>
                      <input
                        type="checkbox"
                        checked={draft.is_enabled}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [carrier.code]: { ...draft, is_enabled: e.target.checked },
                          }))
                        }
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                    </label>
                    <div>
                      <label
                        htmlFor={`multiplier-${carrier.code}`}
                        className="block text-xs font-medium text-slate-700"
                      >
                        Rate Multiplier
                      </label>
                      <input
                        id={`multiplier-${carrier.code}`}
                        type="number"
                        step="0.01"
                        min="0.01"
                        max="10.00"
                        value={draft.rate_multiplier}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [carrier.code]: { ...draft, rate_multiplier: e.target.value },
                          }))
                        }
                        className={INPUT_CLASS}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 text-sm text-slate-600">
                    Rate Multiplier:{" "}
                    <span className="font-semibold text-slate-900">{carrier.rate_multiplier}×</span>
                  </div>
                )}
              </div>

              {isAdmin && (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    disabled={savingCode === carrier.code}
                    onClick={() => handleSave(carrier.code)}
                    className="w-full rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {savingCode === carrier.code ? "Saving..." : "Save"}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function UsersTab({
  users,
  roles,
  currentUserId,
  isAdmin,
  canReadUsers,
  canReadRoles,
  onRefresh,
}) {
  const { showToast } = useToast();
  const rolesHeadingId = useId();
  const usersHeadingId = useId();
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_USER_FORM);
  const [saving, setSaving] = useState(false);

  const roleOptions = roles.length > 0 ? roles.map((item) => item.code) : CANONICAL_ROLE_CODES;

  const handleCreateUser = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await apiFetch("/users", {
        method: "POST",
        body: JSON.stringify(form),
      });
      showToast("User created", "success");
      setForm(EMPTY_USER_FORM);
      setFormOpen(false);
      await onRefresh();
    } catch (err) {
      showToast(err?.message || "Failed to create user", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateUser = async (userId, patch, successMsg) => {
    try {
      await apiFetch(`/users/${userId}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      showToast(successMsg, "success");
      await onRefresh();
    } catch (err) {
      showToast(err?.message || "Failed to update user", "error");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Users &amp; Roles</h2>
          <p className="text-sm text-slate-600">
            {isAdmin
              ? "Manage portal accounts and role-based permissions."
              : "View portal accounts and role-based permissions."}
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => setFormOpen((open) => !open)}
            className="rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white shadow-xs hover:bg-indigo-700"
          >
            + Add User
          </button>
        )}
      </div>

      {isAdmin && formOpen && (
        <form
          onSubmit={handleCreateUser}
          className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Create Portal User</h3>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="text-sm text-slate-500 hover:text-slate-700"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="user-full-name" className="block text-xs font-medium text-slate-700">
                Full Name
              </label>
              <input
                id="user-full-name"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                className={INPUT_CLASS}
                placeholder="Jane Dispatcher"
              />
            </div>
            <div>
              <label htmlFor="user-email" className="block text-xs font-medium text-slate-700">
                Email
              </label>
              <input
                id="user-email"
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={INPUT_CLASS}
                placeholder="jane@shipmentportal.local"
              />
            </div>
            <div>
              <label htmlFor="user-password" className="block text-xs font-medium text-slate-700">
                Password
              </label>
              <input
                id="user-password"
                type="password"
                minLength={6}
                required
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className={INPUT_CLASS}
                placeholder="Minimum 6 characters"
              />
            </div>
            <div>
              <label htmlFor="user-role" className="block text-xs font-medium text-slate-700">
                Role
              </label>
              <select
                id="user-role"
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
                className={INPUT_CLASS}
              >
                {roleOptions.map((roleCode) => (
                  <option key={roleCode} value={roleCode}>
                    {roleCode}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? "Creating..." : "Create User"}
            </button>
          </div>
        </form>
      )}

      {canReadRoles && (
        <div className="space-y-2">
          <div>
            <h3 id={rolesHeadingId} className="text-sm font-semibold text-slate-900">
              Roles &amp; Permissions
            </h3>
            <p className="text-xs text-slate-500">
              Canonical RBAC roles and granted permission scopes.
            </p>
          </div>
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-labelledby={rolesHeadingId}>
              <table aria-label="Roles & Permissions" className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th scope="col" className="px-4 py-3">Role</th>
                    <th scope="col" className="px-4 py-3">Name</th>
                    <th scope="col" className="px-4 py-3">Permissions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {roles.map((roleItem) => (
                    <tr key={roleItem.id || roleItem.code} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="inline-flex items-center rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200">
                          {roleItem.code}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                        {roleItem.name}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          {(roleItem.permissions || []).map((perm) => (
                            <span
                              key={perm}
                              className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700 ring-1 ring-inset ring-slate-200"
                            >
                              {perm}
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {roles.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                        No roles configured.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {canReadUsers && (
        <div className="space-y-2">
          <div>
            <h3 id={usersHeadingId} className="text-sm font-semibold text-slate-900">
              Portal Users
            </h3>
            <p className="text-xs text-slate-500">
              Assigned user accounts and active status.
            </p>
          </div>
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-labelledby={usersHeadingId}>
              <table aria-label="Users" className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th scope="col" className="px-4 py-3">User</th>
                    <th scope="col" className="px-4 py-3">Email</th>
                    <th scope="col" className="px-4 py-3">Role</th>
                    <th scope="col" className="px-4 py-3">Status</th>
                    {isAdmin && <th scope="col" className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((account) => {
                    const isSelf = account.id === currentUserId;
                    return (
                      <tr key={account.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-medium text-slate-900">
                          {account.full_name}
                          {isSelf && (
                            <span className="ml-2 text-xs font-normal text-slate-400">(You)</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-600">{account.email}</td>
                        <td className="px-4 py-3">
                          {isAdmin ? (
                            <select
                              aria-label={`Role for ${account.email}`}
                              value={account.role}
                              disabled={isSelf}
                              onChange={(e) =>
                                handleUpdateUser(
                                  account.id,
                                  { role: e.target.value },
                                  "User role updated"
                                )
                              }
                              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 disabled:bg-slate-100 disabled:text-slate-500"
                            >
                              {roleOptions.map((roleCode) => (
                                <option key={roleCode} value={roleCode}>
                                  {roleCode}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 ring-1 ring-inset ring-slate-200">
                              {account.role}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <ActivePill active={account.is_active} />
                        </td>
                        {isAdmin && (
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              disabled={isSelf}
                              onClick={() =>
                                handleUpdateUser(
                                  account.id,
                                  { is_active: !account.is_active },
                                  account.is_active ? "User deactivated" : "User activated"
                                )
                              }
                              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {account.is_active ? "Deactivate" : "Activate"}
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {users.length === 0 && (
                    <tr>
                      <td colSpan={isAdmin ? 5 : 4} className="px-4 py-8 text-center text-slate-500">
                        No users found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function SettingsPage() {
  const { user, hasPermission, hasAnyPermission } = useAuth();
  const isAdmin = hasPermission("*");
  const canReadUsers = hasPermission("users:read");
  const canReadRoles = hasPermission("roles:read");
  const canViewUsersAndRoles = hasAnyPermission(["users:read", "roles:read"]);

  const [activeTab, setActiveTab] = useState("warehouses");
  const [warehouses, setWarehouses] = useState([]);
  const [presets, setPresets] = useState([]);
  const [carriers, setCarriers] = useState([]);
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadSettings = useCallback(async () => {
    setError("");
    try {
      const [whData, presetData, carrierData, userData, roleData] = await Promise.all([
        apiFetch("/warehouses"),
        apiFetch("/parcel-presets"),
        apiFetch("/carriers"),
        canReadUsers ? apiFetch("/users") : Promise.resolve([]),
        canReadRoles ? apiFetch("/roles") : Promise.resolve([]),
      ]);
      setWarehouses(whData || []);
      setPresets(presetData || []);
      setCarriers(carrierData || []);
      if (canReadUsers) {
        setUsers(userData || []);
      }
      if (canReadRoles) {
        setRoles(roleData || []);
      }
    } catch (err) {
      setError(err?.message || "Failed to load settings.");
    } finally {
      setLoading(false);
    }
  }, [canReadUsers, canReadRoles]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const tabs = [
    { id: "warehouses", label: "Warehouses" },
    { id: "presets", label: "Parcel Presets" },
    { id: "carriers", label: "Carriers" },
    ...(canViewUsersAndRoles ? [{ id: "users", label: "Users & Roles" }] : []),
  ];

  const currentTab = tabs.some((tab) => tab.id === activeTab) ? activeTab : "warehouses";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Settings</h1>
          <p className="mt-1 text-sm text-slate-600">
            Configure warehouses, parcel presets, carrier adapters
            {canViewUsersAndRoles ? ", and portal user roles." : "."}
          </p>
        </div>
        {!isAdmin && (
          <span className="inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-200">
            Read-only access ({user?.role})
          </span>
        )}
      </div>

      <div
        role="tablist"
        aria-label="Settings sections"
        className="flex flex-wrap gap-1 border-b border-slate-200"
      >
        {tabs.map((tab) => {
          const selected = currentTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActiveTab(tab.id)}
              className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                selected
                  ? "border-indigo-600 text-indigo-600"
                  : "border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div
          role="status"
          className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500"
        >
          Loading settings...
        </div>
      ) : (
        <div role="tabpanel">
          {currentTab === "warehouses" && (
            <WarehousesTab warehouses={warehouses} isAdmin={isAdmin} onRefresh={loadSettings} />
          )}
          {currentTab === "presets" && (
            <ParcelPresetsTab presets={presets} isAdmin={isAdmin} onRefresh={loadSettings} />
          )}
          {currentTab === "carriers" && (
            <CarriersTab carriers={carriers} isAdmin={isAdmin} onRefresh={loadSettings} />
          )}
          {currentTab === "users" && canViewUsersAndRoles && (
            <UsersTab
              users={users}
              roles={roles}
              currentUserId={user?.id}
              isAdmin={isAdmin}
              canReadUsers={canReadUsers}
              canReadRoles={canReadRoles}
              onRefresh={loadSettings}
            />
          )}
        </div>
      )}
    </div>
  );
}

export default SettingsPage;
