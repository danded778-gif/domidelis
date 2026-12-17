function verificarChartJs(canvas) {
    if (typeof Chart !== 'undefined') return true;

    const contenedor = canvas.closest('.inf-chart-wrap') || canvas.parentElement;
    if (contenedor && !contenedor.querySelector('.inf-chart-aviso')) {
        const aviso = document.createElement('p');
        aviso.className = 'inf-chart-aviso';
        aviso.setAttribute('role', 'status');
        aviso.textContent = 'No se pudo cargar Chart.js. Los valores y tablas del informe siguen disponibles.';
        contenedor.appendChild(aviso);
    }

    console.error('Chart.js no está disponible; se omiten los gráficos del informe.');
    return false;
}
