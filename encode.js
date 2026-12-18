/* encode.js — "Encode past receipt": lets an admin type in sales that were made
 * outside this system (paper receipts, notebook, old system) so they appear in
 * Orders, Reports, the dashboard and customer totals.
 *
 *  - saved as normal completed orders, dated with the date you enter
 *  - tagged source: 'encoded' (+ encodedAt / encodedBy) so they can be told apart
 *  - stock is NOT changed (the sale already happened and stock was counted)
 *  - admin only (button hidden for cashiers; firestore.rules enforce it too)
 *  - "Save & add another" keeps date / payment / cashier for fast batch entry
 */
(function () {
    'use strict';

    const $ = (s, r) => (r || document).querySelector(s);
    const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
    const pad = n => String(n).padStart(2, '0');
    const round2 = n => Math.round((Number(n) || 0) * 100) / 100;
    const peso = n => '₱' + round2(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const toLocalInput = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const toast = (m, t) => (typeof window.showToast === 'function' ? window.showToast(m, t || 'success') : alert(m));

    const user = () => window.POS_CURRENT_USER || {};
    const isAdmin = () => String(user().role || user().user_metadata?.role || user().app_metadata?.role || '').trim().toLowerCase() === 'admin';
    const actorName = () => user().user_metadata?.full_name || user().displayName || (user().email || '').split('@')[0] || '';
    const taxRate = () => {
        const raw = Number((window.POS_SETTINGS?.get?.() || {}).taxRate);
        return Number.isFinite(raw) && raw >= 0 ? raw : 8;
    };

    let modal = null, products = [], saving = false, taxTouched = false;

    function build() {
        modal = document.createElement('div');
        modal.className = 'modal-overlay';
        modal.id = 'encodeModal';
        modal.innerHTML = `
        <div class="enc-card" role="dialog" aria-modal="true" aria-labelledby="encTitle">
            <button type="button" class="modal-close" id="encClose" aria-label="Close"><i class="fas fa-times"></i></button>
            <h2 id="encTitle"><i class="fas fa-keyboard"></i> Encode past receipt</h2>
            <p class="enc-hint">Record a sale made outside this system. It is added to Orders, Reports and customer totals using the date you enter. Stock is not changed. Internal record only &mdash; not an official invoice.</p>

            <div class="enc-grid">
                <div class="form-group"><label for="encDate">Date &amp; time of sale</label><input type="datetime-local" id="encDate"></div>
                <div class="form-group"><label for="encRef">Original receipt no. (optional)</label><input type="text" id="encRef" maxlength="40" placeholder="e.g. 0123"></div>
                <div class="form-group"><label for="encName">Customer name (optional)</label><input type="text" id="encName" maxlength="80" autocomplete="off"></div>
                <div class="form-group"><label for="encPhone">Phone (optional)</label><input type="tel" id="encPhone" inputmode="numeric" maxlength="13" placeholder="09XX XXX XXXX"></div>
                <div class="form-group"><label for="encCashier">Processed by</label><input type="text" id="encCashier" maxlength="60"></div>
                <div class="form-group"><label for="encPay">Payment</label>
                    <select id="encPay"><option value="cash">Cash</option><option value="gcash">GCash</option></select></div>
                <div class="form-group" id="encGcashRow" hidden><label for="encGcash">GCash reference (optional)</label><input type="text" id="encGcash" maxlength="30" inputmode="numeric"></div>
            </div>

            <h3 class="enc-sub">Items</h3>
            <div class="enc-head"><span>Item</span><span>Qty</span><span>Price</span><span>Amount</span><span></span></div>
            <div id="encItems"></div>
            <datalist id="encProducts"></datalist>
            <button type="button" class="secondary-btn enc-add" id="encAddRow"><i class="fas fa-plus"></i> Add item</button>

            <div class="enc-totals">
                <div><span>Subtotal</span><b id="encSubtotal">₱0.00</b></div>
                <div class="enc-taxrow"><label for="encTax" id="encTaxLabel">Tax</label><input type="number" id="encTax" min="0" step="0.01" inputmode="decimal"></div>
                <div class="enc-grand"><span>Total</span><b id="encTotal">₱0.00</b></div>
            </div>

            <div class="form-group"><label for="encNotes">Notes (optional)</label><input type="text" id="encNotes" maxlength="200" placeholder="e.g. from notebook page 12"></div>
            <label class="enc-check" id="encCustRow"><input type="checkbox" id="encCust" checked> Add to this customer's order count and total spent</label>

            <div class="enc-error" id="encError" role="alert"></div>
            <div class="enc-actions">
                <button type="button" class="secondary-btn" id="encCancel">Cancel</button>
                <button type="button" class="secondary-btn" id="encSaveNext">Save &amp; add another</button>
                <button type="button" class="submit-btn" id="encSave"><i class="fas fa-check"></i> Save receipt</button>
            </div>
        </div>`;
        document.body.appendChild(modal);

        $('#encClose').addEventListener('click', close);
        $('#encCancel').addEventListener('click', close);
        modal.addEventListener('mousedown', e => { if (e.target === modal) close(); });
        $('#encAddRow').addEventListener('click', () => { addRow(); });
        $('#encPay').addEventListener('change', () => { $('#encGcashRow').hidden = $('#encPay').value !== 'gcash'; });
        $('#encTax').addEventListener('input', () => { taxTouched = true; totals(); });
        $('#encName').addEventListener('input', () => { $('#encCustRow').style.opacity = $('#encName').value.trim() ? '1' : '.5'; });
        $('#encItems').addEventListener('input', onItemInput);
        $('#encItems').addEventListener('click', e => {
            const b = e.target.closest('.enc-del'); if (!b) return;
            if ($$('.enc-row').length > 1) b.closest('.enc-row').remove(); else clearRow(b.closest('.enc-row'));
            totals();
        });
        $('#encSave').addEventListener('click', () => save(false));
        $('#encSaveNext').addEventListener('click', () => save(true));
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && modal.classList.contains('show')) close(); });
    }

    // ---------- item rows ----------
    function addRow(focus) {
        const row = document.createElement('div');
        row.className = 'enc-row';
        row.innerHTML = `
            <input type="text" class="enc-name" list="encProducts" placeholder="Item (type to search inventory)" maxlength="120" autocomplete="off">
            <input type="number" class="enc-qty" min="1" step="1" value="1" inputmode="numeric" aria-label="Quantity">
            <input type="number" class="enc-price" min="0" step="0.01" inputmode="decimal" placeholder="0.00" aria-label="Price">
            <span class="enc-line">₱0.00</span>
            <button type="button" class="enc-del" aria-label="Remove item"><i class="fas fa-trash"></i></button>`;
        $('#encItems').appendChild(row);
        if (focus !== false) $('.enc-name', row).focus();
        return row;
    }
    function clearRow(row) {
        $('.enc-name', row).value = ''; $('.enc-qty', row).value = '1'; $('.enc-price', row).value = '';
        delete row.dataset.pid; delete row.dataset.cat; $('.enc-line', row).textContent = peso(0);
    }
    function onItemInput(e) {
        const row = e.target.closest('.enc-row'); if (!row) return;
        if (e.target.classList.contains('enc-name')) {
            const p = products.find(x => x.name === e.target.value);
            if (p) {
                row.dataset.pid = p.id || ''; row.dataset.cat = p.category || '';
                const price = $('.enc-price', row);
                if (!price.value && Number(p.price) > 0) price.value = round2(p.price);
            } else { delete row.dataset.pid; delete row.dataset.cat; }
        }
        totals();
    }
    function readItems() {
        return $$('.enc-row').map(row => ({
            row,
            name: $('.enc-name', row).value.trim(),
            qty: Number($('.enc-qty', row).value),
            price: Number($('.enc-price', row).value),
            productId: row.dataset.pid || '', category: row.dataset.cat || ''
        }));
    }
    function totals() {
        let sub = 0;
        readItems().forEach(it => {
            const line = (Number.isFinite(it.qty) && Number.isFinite(it.price)) ? it.qty * it.price : 0;
            $('.enc-line', it.row).textContent = peso(line);
            sub += line;
        });
        sub = round2(sub);
        $('#encTaxLabel').textContent = `Tax (${taxRate()}% auto)`;
        if (!taxTouched) $('#encTax').value = round2(sub * taxRate() / 100);
        const tax = round2(Number($('#encTax').value) || 0);
        $('#encSubtotal').textContent = peso(sub);
        $('#encTotal').textContent = peso(sub + tax);
        return { sub, tax, total: round2(sub + tax) };
    }

    // ---------- open / close ----------
    async function open() {
        if (!isAdmin()) { toast('Only an admin can encode past receipts.', 'error'); return; }
        if (!modal) build();
        resetForm(true);
        modal.classList.add('show');
        $('#encRef').focus();
        try {                                       // product suggestions (non-blocking)
            const r = await window.POS_SUPABASE?.getInventoryProducts?.();
            products = (r?.data || []).filter(p => p && p.name).slice(0, 1500);
            $('#encProducts').innerHTML = products.map(p => `<option value="${esc(p.name)}"></option>`).join('');
        } catch (e) { products = []; }
    }
    function close() { if (saving) return; modal?.classList.remove('show'); }

    function resetForm(full) {
        const keep = full ? {} : { date: $('#encDate').value, pay: $('#encPay').value, cashier: $('#encCashier').value };
        $('#encItems').innerHTML = '';
        ['encRef', 'encName', 'encPhone', 'encGcash', 'encNotes'].forEach(id => $('#' + id).value = '');
        taxTouched = false; $('#encTax').value = '';
        $('#encError').textContent = '';
        $('#encCust').checked = true; $('#encCustRow').style.opacity = '.5';
        $('#encDate').max = toLocalInput(new Date());
        $('#encDate').value = keep.date || toLocalInput(new Date());
        $('#encPay').value = keep.pay || 'cash';
        $('#encGcashRow').hidden = $('#encPay').value !== 'gcash';
        $('#encCashier').value = keep.cashier != null ? keep.cashier : actorName();
        addRow(false);
        totals();
    }

    // ---------- validation + save ----------
    function fail(msg, el) { $('#encError').textContent = msg; el?.focus?.(); return null; }

    function collect() {
        $('#encError').textContent = '';
        const dateVal = $('#encDate').value;
        const when = dateVal ? new Date(dateVal) : null;
        if (!when || isNaN(when)) return fail('Enter the date and time of the sale.', $('#encDate'));
        if (when.getTime() > Date.now() + 5 * 60000) return fail('The sale date cannot be in the future.', $('#encDate'));

        const phoneRaw = $('#encPhone').value.trim();
        const phone = phoneRaw.replace(/\D/g, '');
        if (phoneRaw && phone.length !== 11) return fail('Phone must be exactly 11 digits (e.g. 0917 123 4567).', $('#encPhone'));

        const rows = readItems().filter(it => it.name || $('.enc-price', it.row).value);
        if (!rows.length) return fail('Add at least one item.', $('.enc-name'));
        for (const it of rows) {
            if (!it.name) return fail('Every line needs an item name.', $('.enc-name', it.row));
            if (!Number.isInteger(it.qty) || it.qty < 1 || it.qty > 9999) return fail(`Quantity for "${it.name}" must be a whole number from 1 to 9999.`, $('.enc-qty', it.row));
            if (!Number.isFinite(it.price) || it.price < 0 || it.price > 1000000) return fail(`Enter a valid price for "${it.name}".`, $('.enc-price', it.row));
        }
        const t = totals();
        const tax = Number($('#encTax').value || 0);
        if (!Number.isFinite(tax) || tax < 0) return fail('Tax must be zero or more.', $('#encTax'));
        if (t.total <= 0) return fail('The total must be more than zero.');
        if (t.total >= 10000000) return fail('That total looks too large. Check the prices.');

        const ref = $('#encRef').value.trim();
        if (ref) {                                  // duplicate guard against cached orders
            let existing = [];
            try { existing = JSON.parse(localStorage.getItem('pos_orders') || '[]'); } catch (e) {}
            if (existing.some(o => o.externalRef && String(o.externalRef).toLowerCase() === ref.toLowerCase()) &&
                !confirm(`Receipt no. "${ref}" was already encoded. Save it again anyway?`)) return null;
        }

        const stamp = `${when.getFullYear()}${pad(when.getMonth() + 1)}${pad(when.getDate())}-${pad(when.getHours())}${pad(when.getMinutes())}${pad(when.getSeconds())}`;
        const pay = $('#encPay').value === 'gcash' ? 'gcash' : 'cash';
        const gref = $('#encGcash').value.trim();
        const notes = $('#encNotes').value.trim();
        return {
            id: `ENC-${stamp}-${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`,
            createdAt: when.toISOString(),
            customerName: $('#encName').value.trim(),
            customerPhone: phone,
            processedBy: $('#encCashier').value.trim(),
            items: rows.map(it => ({ name: it.name, productId: it.productId, category: it.category, size: '', brand: '', quantity: it.qty, price: round2(it.price) })),
            subtotal: t.sub, tax: round2(tax), total: t.total,
            paymentMethod: pay, status: 'Completed',
            source: 'encoded', encodedAt: new Date().toISOString(), encodedBy: actorName(),
            ...(ref ? { externalRef: ref } : {}),
            ...(notes ? { notes } : {}),
            ...(pay === 'gcash' && gref ? { gcashReference: gref } : {})
        };
    }

    async function bumpCustomer(order) {
        const api = window.POS_SUPABASE;
        if (!order.customerName || !api) return;
        try {
            const r = await api.getCustomers();
            const list = !r.error && Array.isArray(r.data) ? r.data : [];
            const ex = list.find(c => String(c.name || '').toLowerCase() === order.customerName.toLowerCase());
            if (ex) {
                await api.updateCustomer(ex.id, {
                    orders: (Number(ex.orders) || 0) + 1,
                    totalSpent: round2((Number(ex.totalSpent) || 0) + order.total),
                    ...(order.customerPhone ? { phone: order.customerPhone } : {})
                });
            } else {
                await api.addCustomer({ name: order.customerName, email: '', phone: order.customerPhone || '', orders: 1, totalSpent: order.total });
            }
            localStorage.setItem('pos_customers_cache_ready', 'false');   // make the Customers page re-read
        } catch (e) { console.warn('Customer update failed:', e); toast('Receipt saved, but the customer record could not be updated.', 'error'); }
    }

    async function save(addAnother) {
        if (saving) return;
        if (!isAdmin()) return toast('Only an admin can encode past receipts.', 'error');
        const order = collect();
        if (!order) return;
        if (!navigator.onLine) return fail('You are offline. Connect to the internet to encode receipts.');
        saving = true;
        const btns = ['#encSave', '#encSaveNext', '#encCancel'].map(sel => $(sel));
        btns.forEach(b => b.disabled = true);
        try {
            const res = await window.POS_SUPABASE.addOrder(order);
            if (res?.error) throw res.error;
            try {
                const cached = JSON.parse(localStorage.getItem('pos_orders') || '[]');
                cached.unshift(order);
                localStorage.setItem('pos_orders', JSON.stringify(cached.slice(0, 2000)));
            } catch (e) {}
            if ($('#encCust').checked) await bumpCustomer(order);
            window.POS_APP_LOG?.('transaction', 'orders',
                `Encoded past receipt ${order.id}${order.externalRef ? ` (no. ${order.externalRef})` : ''} · ${peso(order.total)} · dated ${new Date(order.createdAt).toLocaleString()}`,
                'info', { id: order.id, total: order.total, source: 'encoded' });
            window.dispatchEvent(new CustomEvent('pos-order-created'));
            saving = false; btns.forEach(b => b.disabled = false);
            toast(`Saved ${order.id} · ${peso(order.total)}`, 'success');
            if (addAnother) { resetForm(false); $('#encRef').focus(); } else close();
        } catch (err) {
            saving = false; btns.forEach(b => b.disabled = false);
            fail(err?.code === 'permission-denied'
                ? 'Permission denied. Publish the updated firestore.rules, then try again.'
                : 'Could not save: ' + (err?.message || 'unknown error'));
        }
    }

    document.addEventListener('click', e => { if (e.target.closest('#encodeReceiptBtn')) open(); });
    window.POS_ENCODE = { open };
})();
