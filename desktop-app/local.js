const $ = id => document.getElementById(id);
async function refresh() {
  try {
    const { connected, current, records, pending, syncStatus, diskError } = await window.weighing.status();
    $('scale').textContent = connected ? current
      ? `PLU ${current.plu} · ${current.peso.toFixed(3)} kg · ${current.internal_code} · ${current.saved ? 'Guardada en esta PC' : 'Guardando…'}`
      : 'Balanza conectada. Con el plato vacío, colocá una lata y esperá el peso estable.'
      : 'Balanza desconectada. Revisá el cable o el puerto COM.';
    $('sync').textContent = `${pending} lata(s) pendientes de sincronizar. ${syncStatus}`;
    $('recent').replaceChildren(...records.map(record => {
      const li = document.createElement('li');
      li.textContent = `${new Date(record.weighedAt).toLocaleString('es-AR')} · PLU ${record.plu} · ${record.peso.toFixed(3)} kg · ${record.synced ? 'Sincronizada' : 'Guardada en esta PC'}`;
      return li;
    }));
    $('error').textContent = diskError;
  } catch (error) { $('error').textContent = error.message; }
}
$('online').onclick = () => window.weighing.online().catch(error => { $('error').textContent = error.message; });
void refresh();
setInterval(refresh, 500);
