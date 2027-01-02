import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  Barcode,
  Camera,
  CheckCircle2,
  Edit3,
  ImagePlus,
  Minus,
  Package,
  Plus,
  RefreshCw,
  ScanBarcode,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { api } from '../api';
import { COMMON_UNITS, formatQty } from '../utils';

async function loadQrLibrary() {
  const mod = await import('html5-qrcode');
  const F = mod.Html5QrcodeSupportedFormats;
  return {
    Html5Qrcode: mod.Html5Qrcode,
    formats: [
      F.EAN_13,
      F.EAN_8,
      F.UPC_A,
      F.UPC_E,
      F.CODE_128,
      F.CODE_39,
      F.ITF,
      F.QR_CODE,
    ],
  };
}

function sourceLabel(source) {
  if (source === 'openfoodfacts') return 'Open Food Facts';
  if (source === 'openbeautyfacts') return 'Open Beauty Facts';
  if (source === 'openproductsfacts') return 'Open Products Facts';
  if (source === 'catalog') return 'Saved Product Catalog';
  return 'Household Inventory';
}

export default function BarcodeScannerModal({
  meta,
  mode = 'inventory', // 'inventory' (full scan -> save/restock flow) | 'pick' (scan & return lookup to ItemModal)
  onClose,
  onSaveNewItem,
  onAdjustExisting,
  onEditExisting,
  onOpenFullForm,
  onPickedBarcode,
}) {
  const readerDomId = `hearth-scanner-${useId().replace(/:/g, '')}`;
  const scannerRef = useRef(null);
  const scanLockedRef = useRef(false);
  const photoInputRef = useRef(null);

  const [phase, setPhase] = useState('scanning'); // 'scanning' | 'looking_up' | 'result'
  const [cameraState, setCameraState] = useState('starting'); // 'starting' | 'active' | 'unavailable'
  const [cameraNote, setCameraNote] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [scannedCode, setScannedCode] = useState('');
  const [lookupResult, setLookupResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Quick-save form state for newly scanned products
  const [quickForm, setQuickForm] = useState({
    name: '',
    brand: '',
    unit: 'pcs',
    package_size: '',
    image_url: '',
    category_id: meta.categories[0]?.id || '',
    location_id: meta.locations[0]?.id || '',
    store_id: meta.stores[0]?.id || '',
    quantity: '1',
    expiry_date: '',
  });

  const stopCamera = useCallback(async () => {
    const inst = scannerRef.current;
    scannerRef.current = null;
    if (!inst) return;
    try {
      const state = inst.getState?.();
      // 2 = SCANNING, 3 = PAUSED
      if (state === 2 || state === 3) {
        await inst.stop();
      }
    } catch {
      // ignore stop errors when camera never fully started
    }
    try {
      inst.clear();
    } catch {
      // ignore clear errors
    }
  }, []);

  const runLookup = useCallback(
    async (rawCode) => {
      const code = String(rawCode || '').trim();
      if (!code) return;
      setError('');
      setScannedCode(code);
      setPhase('looking_up');
      await stopCamera();

      try {
        if (navigator.vibrate) {
          navigator.vibrate(60);
        }
      } catch {
        // ignore vibration errors
      }

      try {
        const res = await api.lookupBarcode(code);

        if (mode === 'pick') {
          onPickedBarcode?.(code, res);
          return;
        }

        setLookupResult(res);
        if (res?.found && res.suggestion) {
          const s = res.suggestion;
          setQuickForm({
            name: s.name || '',
            brand: s.brand || '',
            unit: s.unit || 'pcs',
            package_size: s.package_size || '',
            image_url: s.image_url || '',
            category_id: s.suggested_category_id ?? meta.categories[0]?.id ?? '',
            location_id: meta.locations[0]?.id ?? '',
            store_id: meta.stores[0]?.id ?? '',
            quantity: '1',
            expiry_date: '',
          });
        } else if (!res?.found) {
          setQuickForm({
            name: '',
            brand: '',
            unit: 'pcs',
            package_size: '',
            image_url: '',
            category_id: meta.categories[0]?.id ?? '',
            location_id: meta.locations[0]?.id ?? '',
            store_id: meta.stores[0]?.id ?? '',
            quantity: '1',
            expiry_date: '',
          });
        }
        setPhase('result');
      } catch (err) {
        setError(err.message || 'Lookup failed. You can still add this product manually.');
        setLookupResult({ found: false, source: 'none', suggestion: null });
        setPhase('result');
      }
    },
    [meta.categories, meta.locations, meta.stores, mode, onPickedBarcode, stopCamera]
  );

  const startCamera = useCallback(async () => {
    scanLockedRef.current = false;
    setError('');
    setCameraState('starting');
    setCameraNote('');

    const hasMedia = Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    if (!window.isSecureContext || !hasMedia) {
      setCameraState('unavailable');
      setCameraNote(
        !window.isSecureContext
          ? 'Live camera requires HTTPS (e.g. via Tailscale Serve). You can still snap a photo of any barcode below or type the digits.'
          : 'Camera not detected on this device. Snap a photo of a barcode or enter the digits below.'
      );
      return;
    }

    await stopCamera();

    const el = document.getElementById(readerDomId);
    if (!el) return;

    try {
      const { Html5Qrcode, formats } = await loadQrLibrary();
      const html5Qr = new Html5Qrcode(readerDomId, {
        formatsToSupport: formats,
        experimentalFeatures: { useBarCodeDetectorIfSupported: true },
        verbose: false,
      });
      scannerRef.current = html5Qr;

      await html5Qr.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: (vw, vh) => ({
            width: Math.min(Math.floor(vw * 0.84), 300),
            height: Math.min(Math.floor(vh * 0.48), 160),
          }),
          aspectRatio: 1.45,
        },
        (decodedText) => {
          if (scanLockedRef.current) return;
          scanLockedRef.current = true;
          runLookup(decodedText);
        },
        () => {
          // frame without barcode — ignore
        }
      );
      setCameraState('active');
    } catch (err) {
      await stopCamera();
      setCameraState('unavailable');
      const msg = String(err?.message || err || '');
      if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')) {
        setCameraNote('Camera permission was blocked. Allow camera access or snap a barcode photo below.');
      } else {
        setCameraNote('Could not start live camera. Use "Scan from Photo" or enter the barcode digits below.');
      }
    }
  }, [readerDomId, runLookup, stopCamera]);

  useEffect(() => {
    if (phase === 'scanning') {
      const timer = setTimeout(() => {
        startCamera();
      }, 60);
      return () => {
        clearTimeout(timer);
        stopCamera();
      };
    }
    return undefined;
  }, [phase, startCamera, stopCamera]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  async function handlePhotoUpload(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setBusy(true);
    await stopCamera();

    const tempId = `${readerDomId}-file`;
    let tempEl = document.getElementById(tempId);
    if (!tempEl) {
      tempEl = document.createElement('div');
      tempEl.id = tempId;
      tempEl.style.display = 'none';
      document.body.appendChild(tempEl);
    }

    try {
      const { Html5Qrcode, formats } = await loadQrLibrary();
      const fileScanner = new Html5Qrcode(tempId, {
        formatsToSupport: formats,
        verbose: false,
      });
      const decodedText = await fileScanner.scanFile(file, false);
      try {
        fileScanner.clear();
      } catch {
        // ignore
      }
      await runLookup(decodedText);
    } catch {
      setError('No barcode could be read from that photo. Try getting closer with good lighting, or type the digits below.');
      setPhase('scanning');
    } finally {
      tempEl?.remove();
      setBusy(false);
    }
  }

  function handleScanAnother() {
    setLookupResult(null);
    setScannedCode('');
    setManualCode('');
    setError('');
    setPhase('scanning');
  }

  async function handleQuickAdjust(delta) {
    const item = lookupResult?.item;
    if (!item) return;
    setBusy(true);
    setError('');
    try {
      const updated = await onAdjustExisting(item, delta);
      if (updated) {
        setLookupResult((prev) => (prev ? { ...prev, item: updated } : prev));
      }
    } catch (err) {
      setError(err.message || 'Could not update stock');
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickSave(e) {
    e.preventDefault();
    if (!quickForm.name.trim()) return;
    setBusy(true);
    setError('');
    try {
      const payload = {
        name: quickForm.name.trim(),
        brand: quickForm.brand.trim(),
        barcode: scannedCode,
        unit: quickForm.unit.trim() || 'pcs',
        package_size: quickForm.package_size.trim(),
        image_url: quickForm.image_url.trim(),
        category_id: quickForm.category_id === '' ? null : Number(quickForm.category_id),
        location_id: quickForm.location_id === '' ? null : Number(quickForm.location_id),
        store_id: quickForm.store_id === '' ? null : Number(quickForm.store_id),
        quantity: Math.max(0, Number(quickForm.quantity || 1)),
        min_quantity: 1,
        target_quantity: Math.max(2, Number(quickForm.quantity || 1)),
        expiry_date: quickForm.expiry_date || null,
        notes: quickForm.package_size ? `Size: ${quickForm.package_size}` : '',
        force_shopping: false,
      };
      const created = await onSaveNewItem(payload);
      setLookupResult({ found: true, source: 'local', item: created });
    } catch (err) {
      setError(err.message || 'Could not save product to inventory');
    } finally {
      setBusy(false);
    }
  }

  function handleOpenMoreDetails() {
    onOpenFullForm?.({
      name: quickForm.name,
      brand: quickForm.brand,
      barcode: scannedCode,
      unit: quickForm.unit || 'pcs',
      package_size: quickForm.package_size,
      image_url: quickForm.image_url,
      category_id: quickForm.category_id,
      location_id: quickForm.location_id,
      store_id: quickForm.store_id,
      quantity: quickForm.quantity || '1',
      expiry_date: quickForm.expiry_date,
    });
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="modal modal--scanner"
        role="dialog"
        aria-modal="true"
        aria-labelledby="scanner-modal-title"
      >
        <div className="modal-header">
          <h2 id="scanner-modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ScanBarcode size={20} color="var(--accent)" />
            Scan Product Barcode
          </h2>
          <button
            className="btn btn-ghost btn-icon"
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="alert-banner error">{error}</div>}

          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: 'none' }}
            onChange={handlePhotoUpload}
          />

          {phase === 'scanning' && (
            <>
              <div className={`scanner-stage ${cameraState === 'active' ? 'is-live' : ''}`}>
                <div id={readerDomId} className="scanner-video-host" />
                {cameraState === 'active' && (
                  <div className="scanner-overlay" aria-hidden="true">
                    <div className="scanner-reticle">
                      <span className="scanner-laser" />
                    </div>
                    <span className="scanner-hint">Point camera at product barcode</span>
                  </div>
                )}
                {cameraState === 'starting' && (
                  <div className="scanner-placeholder">
                    <Camera size={28} />
                    <span>Starting camera...</span>
                  </div>
                )}
                {cameraState === 'unavailable' && (
                  <div className="scanner-placeholder">
                    <Camera size={28} />
                    <strong>Live camera unavailable</strong>
                    <p>{cameraNote}</p>
                  </div>
                )}
              </div>

              <div className="scanner-alt-actions">
                <button
                  id="scan-from-photo-btn"
                  type="button"
                  className="btn btn-soft"
                  onClick={() => photoInputRef.current?.click()}
                  disabled={busy}
                  style={{ width: '100%' }}
                >
                  <ImagePlus size={17} />
                  {busy ? 'Reading barcode from photo...' : 'Scan from Photo / Camera Snap'}
                </button>
              </div>

              <form
                className="barcode-input-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (manualCode.trim()) runLookup(manualCode);
                }}
              >
                <div className="barcode-input-wrap">
                  <Barcode size={16} />
                  <input
                    id="scanner-manual-input"
                    className="input tabular"
                    type="text"
                    inputMode="numeric"
                    placeholder="Or enter barcode digits manually..."
                    value={manualCode}
                    onChange={(e) => setManualCode(e.target.value)}
                  />
                </div>
                <button
                  id="scanner-manual-lookup-btn"
                  type="submit"
                  className="btn btn-secondary btn-sm"
                  disabled={!manualCode.trim() || busy}
                >
                  <Search size={15} />
                  Lookup
                </button>
              </form>
            </>
          )}

          {phase === 'looking_up' && (
            <div className="empty-state" style={{ padding: '32px 16px' }}>
              <div className="empty-state-icon">
                <ScanBarcode size={24} />
              </div>
              <h3>Looking up product...</h3>
              <p className="tabular" style={{ fontSize: 13.5 }}>
                Barcode <strong>{scannedCode}</strong> — checking inventory &amp; product catalog
              </p>
            </div>
          )}

          {phase === 'result' && lookupResult?.source === 'local' && lookupResult.item && (
            <div className="scan-result-stack">
              <div className="scan-product-card">
                {lookupResult.item.image_url ? (
                  <img
                    src={lookupResult.item.image_url}
                    alt={lookupResult.item.name}
                    className="scan-product-thumb"
                  />
                ) : (
                  <div className="scan-product-thumb scan-product-thumb--empty">
                    <Package size={24} />
                  </div>
                )}
                <div className="item-primary">
                  <div className="item-title-line">
                    <span className="status-pill ok">
                      <CheckCircle2 size={12} /> In Your Inventory
                    </span>
                  </div>
                  <strong style={{ fontSize: 17 }}>{lookupResult.item.name}</strong>
                  <div className="item-meta-line">
                    {lookupResult.item.brand && <span>{lookupResult.item.brand}</span>}
                    {lookupResult.item.package_size && <span>· {lookupResult.item.package_size}</span>}
                    {lookupResult.item.location_name && <span>· {lookupResult.item.location_name}</span>}
                  </div>
                  <div className="item-meta-line" style={{ marginTop: 4 }}>
                    <span className="shopping-buy-chip tabular">
                      Stock: {formatQty(lookupResult.item.quantity)} {lookupResult.item.unit}
                    </span>
                    <span className="meta-tag tabular">{scannedCode}</span>
                  </div>
                </div>
              </div>

              <div className="scan-stock-actions">
                <button
                  id="scan-restock-plus-btn"
                  type="button"
                  className="btn btn-primary"
                  onClick={() => handleQuickAdjust(1)}
                  disabled={busy}
                >
                  <Plus size={17} />
                  +1 Add to Stock
                </button>
                <button
                  id="scan-consume-minus-btn"
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => handleQuickAdjust(-1)}
                  disabled={busy || Number(lookupResult.item.quantity) <= 0}
                >
                  <Minus size={17} />
                  −1 Used
                </button>
              </div>

              <div className="scan-secondary-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onEditExisting(lookupResult.item)}
                >
                  <Edit3 size={14} />
                  Edit Full Details
                </button>
                <button
                  id="scan-another-btn"
                  type="button"
                  className="btn btn-soft btn-sm"
                  onClick={handleScanAnother}
                >
                  <RefreshCw size={14} />
                  Scan Another
                </button>
              </div>
            </div>
          )}

          {phase === 'result' && lookupResult?.source !== 'local' && (
            <form className="scan-result-stack" onSubmit={handleQuickSave}>
              <div className="scan-product-card">
                {quickForm.image_url ? (
                  <img
                    src={quickForm.image_url}
                    alt={quickForm.name || scannedCode}
                    className="scan-product-thumb"
                  />
                ) : (
                  <div className="scan-product-thumb scan-product-thumb--empty">
                    <Barcode size={24} />
                  </div>
                )}
                <div className="item-primary">
                  <div className="item-title-line">
                    {lookupResult?.found ? (
                      <span className="status-pill ok">
                        <Sparkles size={12} /> Found via {sourceLabel(lookupResult.source)}
                      </span>
                    ) : (
                      <span className="status-pill low">New Barcode</span>
                    )}
                  </div>
                  <strong style={{ fontSize: 16 }}>
                    {quickForm.name || 'Enter product details once'}
                  </strong>
                  <div className="item-meta-line">
                    <span className="meta-tag tabular">{scannedCode}</span>
                    {quickForm.package_size && <span className="meta-tag">{quickForm.package_size}</span>}
                  </div>
                  <span className="field-hint">
                    {lookupResult?.found
                      ? 'Product details cached in your NAS DB. Save below to track stock.'
                      : 'Not in public catalogs yet — saving stores it in your NAS DB for future scans.'}
                  </span>
                </div>
              </div>

              <div className="field-row">
                <div className="field">
                  <label htmlFor="scan-item-name">Product name</label>
                  <input
                    id="scan-item-name"
                    className="input"
                    type="text"
                    placeholder="e.g. Organic Whole Milk"
                    value={quickForm.name}
                    onChange={(e) => setQuickForm((p) => ({ ...p, name: e.target.value }))}
                    required
                    autoFocus={!lookupResult?.found}
                  />
                </div>
                <div className="field">
                  <label htmlFor="scan-item-brand">Brand</label>
                  <input
                    id="scan-item-brand"
                    className="input"
                    type="text"
                    placeholder="e.g. Meiji, Pampers"
                    value={quickForm.brand}
                    onChange={(e) => setQuickForm((p) => ({ ...p, brand: e.target.value }))}
                  />
                </div>
              </div>

              <div className="field-row-compact">
                <div className="field">
                  <label htmlFor="scan-item-qty">Quantity</label>
                  <input
                    id="scan-item-qty"
                    className="input tabular"
                    type="number"
                    step="any"
                    min="0"
                    value={quickForm.quantity}
                    onChange={(e) => setQuickForm((p) => ({ ...p, quantity: e.target.value }))}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="scan-item-unit">Unit</label>
                  <input
                    id="scan-item-unit"
                    className="input"
                    list="hearth-scan-units"
                    value={quickForm.unit}
                    onChange={(e) => setQuickForm((p) => ({ ...p, unit: e.target.value }))}
                  />
                  <datalist id="hearth-scan-units">
                    {COMMON_UNITS.map((u) => (
                      <option key={u} value={u} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="field-row">
                <div className="field">
                  <label htmlFor="scan-item-cat">Category</label>
                  <select
                    id="scan-item-cat"
                    className="select"
                    value={quickForm.category_id}
                    onChange={(e) => setQuickForm((p) => ({ ...p, category_id: e.target.value }))}
                  >
                    <option value="">Uncategorized</option>
                    {meta.categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="scan-item-loc">Storage location</label>
                  <select
                    id="scan-item-loc"
                    className="select"
                    value={quickForm.location_id}
                    onChange={(e) => setQuickForm((p) => ({ ...p, location_id: e.target.value }))}
                  >
                    <option value="">Unspecified</option>
                    {meta.locations.map((l) => (
                      <option key={l.id} value={l.id}>{l.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field">
                <label htmlFor="scan-item-exp">Expiration date (optional)</label>
                <input
                  id="scan-item-exp"
                  className="input tabular"
                  type="date"
                  value={quickForm.expiry_date}
                  onChange={(e) => setQuickForm((p) => ({ ...p, expiry_date: e.target.value }))}
                />
              </div>

              <button
                id="scan-save-inventory-btn"
                type="submit"
                className="btn btn-primary"
                disabled={busy || !quickForm.name.trim()}
                style={{ width: '100%' }}
              >
                <Plus size={16} />
                {busy ? 'Saving to database...' : 'Save to Inventory'}
              </button>

              <div className="scan-secondary-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleOpenMoreDetails}
                >
                  <Edit3 size={14} />
                  More Fields
                </button>
                <button
                  type="button"
                  className="btn btn-soft btn-sm"
                  onClick={handleScanAnother}
                >
                  <RefreshCw size={14} />
                  Scan Another
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
