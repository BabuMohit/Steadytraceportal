'use strict';
class RestBreakSelector extends HTMLElement {
  connectedCallback() {
    if (this.firstElementChild) return;
    this.innerHTML = `<label>Mandatory Rest Break After Task
      <select><option value="0">None (0s)</option><option value="15">15s</option>
        <option value="30">30s</option><option value="60">60s</option>
        <option value="120">120s</option><option value="custom">Custom seconds</option></select>
      </label><label hidden>Custom seconds (0–600)
        <input type="number" min="0" max="600" step="1" required disabled>
      </label>`;
    const select = this.querySelector('select');
    const input = this.querySelector('input');
    const seconds = Number(this.getAttribute('seconds') ?? 0);
    const preset = [...select.options].some(option => option.value === String(seconds));
    select.value = preset ? String(seconds) : 'custom';
    input.value = String(seconds);
    const showCustom = () => {
      input.disabled = select.value !== 'custom';
      input.parentElement.hidden = input.disabled;
    };
    showCustom();
    select.onchange = event => {
      showCustom();
      if (select.value === 'custom') {
        event.stopPropagation();
        input.focus();
        input.select();
      } else {
        input.value = select.value;
      }
    };
    input.onchange = event => {
      if (!input.reportValidity()) event.stopPropagation();
    };
  }

  get value() {
    const select = this.querySelector('select');
    return select.value === 'custom' ? this.querySelector('input').valueAsNumber : Number(select.value);
  }
}
customElements.define('rest-break-selector', RestBreakSelector);
