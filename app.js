// Aegis MedAI Core Application Logic
const API_BASE_URL = 'http://127.0.0.1:8000/api';
let backendOnline = false;

// Global State
let medications = [];
let todayLogs = [];
let allStats = {};
let triggeredReminders = new Set();
let activeAlarmMedId = null;

// Chart instances
let chartDays = null;
let chartTimes = null;
let chartCategories = null;

// Mock interaction pairs for offline compatibility lookup
const OFFLINE_INTERACTIONS = [
    { d1: "aspirin", d2: "warfarin", severity: "Severe", desc: "Increased risk of major bleeding due to additive antiplatelet/anticoagulant effects." },
    { d1: "ibuprofen", d2: "warfarin", severity: "Severe", desc: "NSAID combined with anticoagulants increases risk of gastrointestinal bleeding." },
    { d1: "lisinopril", d2: "spironolactone", severity: "Severe", desc: "Co-administration can cause dangerous levels of hyperkalemia (high potassium)." },
    { d1: "sildenafil", d2: "nitroglycerin", severity: "Severe", desc: "Co-administration can cause an acute, severe, life-threatening drop in blood pressure." },
    { d1: "simvastatin", d2: "amiodarone", severity: "Severe", desc: "Amiodarone increases the risk of simvastatin-induced myopathy and rhabdomyolysis." },
    { d1: "warfarin", d2: "clopidogrel", severity: "Severe", desc: "Combining antiplatelet and anticoagulant therapies carries a very high bleeding risk." },
    { d1: "aspirin", d2: "ibuprofen", severity: "Moderate", desc: "Ibuprofen may decrease the cardioprotective effect of low-dose aspirin." },
    { d1: "metformin", d2: "contrast dye", severity: "Moderate", desc: "Iodinated contrast media can increase metformin levels, risking lactic acidosis." },
    { d1: "amoxicillin", d2: "methotrexate", severity: "Moderate", desc: "Penicillins can decrease methotrexate clearance, increasing drug toxicity." },
    { d1: "citalopram", d2: "ibuprofen", severity: "Moderate", desc: "SSRIs combined with NSAIDs may moderately increase the risk of bleeding." },
    { d1: "albuterol", d2: "propranolol", severity: "Moderate", desc: "Beta-blockers can decrease the effectiveness of beta-agonists like propranolol." }
];

// Initialize Application
document.addEventListener("DOMContentLoaded", async () => {
    updateClock();
    setInterval(updateClock, 1000);
    
    // Check if FastAPI backend is running
    await checkBackendConnection();
    
    // Load data and set up event listeners
    await initData();
    setupEventListeners();
    
    // Set up notifications configuration
    initNotificationsUI();
    
    // Check for medication due times every 15 seconds
    setInterval(checkDoseReminders, 15000);
});

// Update Date & Clock Display
function updateClock() {
    const now = new Date();
    const dateOptions = { month: 'long', day: 'numeric', year: 'numeric' };
    const timeOptions = { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true };
    
    document.getElementById("current-date").textContent = now.toLocaleDateString('en-US', dateOptions);
    document.getElementById("current-time").textContent = now.toLocaleTimeString('en-US', timeOptions);
}

// Convert 24-hour time "HH:MM" to 12-hour "H:MM AM/PM"
function formatTime12Hr(time24) {
    if (!time24) return "";
    try {
        const [hourStr, minStr] = time24.split(":");
        let hour = parseInt(hourStr);
        const ampm = hour >= 12 ? "PM" : "AM";
        hour = hour % 12;
        hour = hour ? hour : 12; // 0 becomes 12
        return `${hour}:${minStr} ${ampm}`;
    } catch (e) {
        return time24;
    }
}

// Ping FastAPI Backend
async function checkBackendConnection() {
    const banner = document.getElementById("mode-banner");
    const bannerText = document.getElementById("mode-text");
    
    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 1500); // 1.5s timeout
        
        const response = await fetch(`${API_BASE_URL}/medications`, { signal: controller.signal });
        clearTimeout(timeoutId);
        
        if (response.ok) {
            backendOnline = true;
            banner.className = "mode-banner server-mode";
            bannerText.innerHTML = `<i class="fa-solid fa-server"></i> Server Mode: Live Connection to FastAPI Backend (Uvicorn:8000)`;
            console.log("Connected to Python FastAPI backend.");
        } else {
            throw new Error("Server error response");
        }
    } catch (e) {
        backendOnline = false;
        banner.className = "mode-banner sandbox-mode";
        bannerText.innerHTML = `<i class="fa-solid fa-circle-nodes animate-glow"></i> Browser Sandbox Mode (Offline). Simulating AI/ML engines in JS.`;
        console.warn("FastAPI backend offline. Falling back to Browser Sandbox Mode.");
    }
}

// Initialize Medication and Log Data
async function initData() {
    if (backendOnline) {
        await loadFromServer();
    } else {
        await loadFromLocalStorage();
    }
    
    renderSchedule();
    updateProgressRing();
    renderCharts(allStats);
}

// Load data using API endpoints
async function loadFromServer() {
    try {
        const medsRes = await fetch(`${API_BASE_URL}/medications`);
        medications = await medsRes.json();
        
        // Fetch dashboard statistics (it also initializes simulated historical logs on server if empty)
        const statsRes = await fetch(`${API_BASE_URL}/dashboard`);
        allStats = await statsRes.json();
        
        // Extract today's logging state
        filterTodayLogsFromServer();
    } catch (e) {
        console.error("Failed to load server data", e);
        backendOnline = false; // Fallback
        await loadFromLocalStorage();
    }
}

// Extract logs for today from the backend historical database
function filterTodayLogsFromServer() {
    const todayStr = new Date().toISOString().split('T')[0];
    // In server mode, the server dashboard stats calculate general percentages,
    // let's fetch today's logs specifically. For simplicity, we query local storage or deduce it from database logs.
    // To make it robust, we can query localStorage for today's temporary state, or check recent logs.
    // Let's store today's taken/missed states in local storage as a quick cache.
    const todayState = localStorage.getItem('today_logs_cache');
    if (todayState) {
        const parsed = JSON.parse(todayState);
        if (parsed.date === todayStr) {
            todayLogs = parsed.logs;
            return;
        }
    }
    todayLogs = [];
}

// Load data using browser LocalStorage (Offline Simulation)
async function loadFromLocalStorage() {
    // 1. Load Medications
    let localMeds = localStorage.getItem('sim_meds');
    if (!localMeds) {
        // Populate default medications
        medications = [
            { id: 101, name: "Atorvastatin", dosage: "10mg", frequency: "Once daily", time: "08:00", category: "Cardiovascular", active: 1 },
            { id: 102, name: "Vitamin D3", dosage: "2000IU", frequency: "Once daily", time: "09:00", category: "Vitamin", active: 1 },
            { id: 103, name: "Ibuprofen", dosage: "400mg", frequency: "As needed", time: "13:00", category: "Pain Relief", active: 1 },
            { id: 104, name: "Amoxicillin", dosage: "500mg", frequency: "Three times daily", time: "20:00", category: "Antibiotic", active: 1 }
        ];
        localStorage.setItem('sim_meds', JSON.stringify(medications));
    } else {
        medications = JSON.parse(localMeds).filter(m => m.active === 1);
    }
    
    // 2. Load Adherence Logs (including historical data for DS charts)
    let localLogs = localStorage.getItem('sim_logs');
    let logs = [];
    if (!localLogs) {
        // Generate simulated logs in JS for data science visualization (60 days)
        logs = generateOfflineSimulatedLogs();
        localStorage.setItem('sim_logs', JSON.stringify(logs));
    } else {
        logs = JSON.parse(localLogs);
    }
    
    // 3. Extract logs logged today
    const todayStr = new Date().toISOString().split('T')[0];
    todayLogs = logs.filter(l => l.timestamp.startsWith(todayStr));
    
    // 4. Calculate stats locally
    calculateOfflineStats(logs);
}

// Generate 60 days of historical data for rich data science dashboard
function generateOfflineSimulatedLogs() {
    const logs = [];
    const today = new Date();
    
    for (let dayOffset = 60; dayOffset > 0; dayOffset--) {
        const logDate = new Date();
        logDate.setDate(today.getDate() - dayOffset);
        const logDateStr = logDate.toISOString().split('T')[0];
        const weekday = logDate.getDay(); // 0 = Sunday, 1 = Monday...
        
        medications.forEach(med => {
            const schedHour = parseInt(med.time.split(':')[0]);
            
            // Set up different adherence rates to make DS insights interesting
            let baseProb = 0.85;
            if (med.category === "Cardiovascular") base_prob = 0.95;
            else if (med.category === "Vitamin") {
                baseProb = 0.80;
                if (weekday === 0 || weekday === 6) baseProb -= 0.15; // weekend drop
            } else if (med.category === "Pain Relief") baseProb = 0.70;
            else if (med.category === "Antibiotic") {
                baseProb = 0.90;
                if (schedHour >= 18) baseProb -= 0.12; // evening antibiotic drops
            }
            
            const taken = Math.random() < baseProb;
            const status = taken ? "taken" : "missed";
            let delay = 0;
            let loggedTime = med.time;
            
            if (taken) {
                // Average delay of 15 min, std deviation of 20 min
                delay = Math.floor((Math.random() - 0.2) * 40); 
                delay = Math.max(-10, Math.min(120, delay));
                
                const schedMin = parseInt(med.time.split(':')[1]);
                const totalMin = schedHour * 60 + schedMin + delay;
                const logHour = Math.floor(totalMin / 60) % 24;
                const logMin = totalMin % 60;
                loggedTime = `${String(logHour).padStart(2, '0')}:${String(logMin).padStart(2, '0')}`;
            }
            
            logs.push({
                medication_id: med.id,
                timestamp: `${logDateStr}T${med.time}:00`,
                status: status,
                logged_time: loggedTime,
                delay_minutes: delay
            });
        });
    }
    return logs;
}

// Calculate Adherence and Data Science stats locally
function calculateOfflineStats(logs) {
    const takenLogs = logs.filter(l => l.status === "taken");
    const missedLogs = logs.filter(l => l.status === "missed");
    const total = logs.length;
    const takenCount = takenLogs.length;
    const adherenceRate = total > 0 ? (takenCount / total) : 1.0;
    
    // Average delay
    const totalDelay = takenLogs.reduce((sum, l) => sum + Math.abs(l.delay_minutes), 0);
    const avgDelay = takenCount > 0 ? (totalDelay / takenCount) : 0.0;
    
    // Adherence by Day of Week
    const daysName = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const dowCounts = Array.from({ length: 7 }, () => ({ taken: 0, total: 0 }));
    
    logs.forEach(l => {
        const dow = new Date(l.timestamp).getDay();
        dowCounts[dow].total++;
        if (l.status === "taken") dowCounts[dow].taken++;
    });
    
    const adherenceByDay = dowCounts.map((c, i) => ({
        day: daysName[i],
        rate: c.total > 0 ? parseFloat((c.taken / c.total).toFixed(2)) : 1.0,
        total: c.total
    }));
    
    // Adherence by Category
    const catCounts = {};
    logs.forEach(l => {
        const med = medications.find(m => m.id === l.medication_id);
        if (!med) return;
        
        if (!catCounts[med.category]) {
            catCounts[med.category] = { taken: 0, total: 0 };
        }
        catCounts[med.category].total++;
        if (l.status === "taken") catCounts[med.category].taken++;
    });
    
    const adherenceByCategory = Object.keys(catCounts).map(cat => ({
        category: cat,
        rate: catCounts[cat].total > 0 ? parseFloat((catCounts[cat].taken / catCounts[cat].total).toFixed(2)) : 1.0,
        total: catCounts[cat].total
    }));
    
    // Adherence by Time of Day
    const timeBins = {
        "Morning (5AM-12PM)": { taken: 0, total: 0 },
        "Afternoon (12PM-5PM)": { taken: 0, total: 0 },
        "Evening (5PM-10PM)": { taken: 0, total: 0 },
        "Night (10PM-5AM)": { taken: 0, total: 0 }
    };
    
    logs.forEach(l => {
        const hr = parseInt(l.timestamp.split('T')[1].split(':')[0]);
        let slot = "Night (10PM-5AM)";
        if (hr >= 5 && hr < 12) slot = "Morning (5AM-12PM)";
        else if (hr >= 12 && hr < 17) slot = "Afternoon (12PM-5PM)";
        else if (hr >= 17 && hr < 22) slot = "Evening (5PM-10PM)";
        
        timeBins[slot].total++;
        if (l.status === "taken") timeBins[slot].taken++;
    });
    
    const adherenceByTime = Object.keys(timeBins).map(slot => ({
        time_slot: slot,
        rate: timeBins[slot].total > 0 ? parseFloat((timeBins[slot].taken / timeBins[slot].total).toFixed(2)) : 1.0,
        total: timeBins[slot].total
    }));
    
    // Generate simulated Insights
    const insights = [];
    if (adherenceRate > 0.90) {
        insights.push("Outstanding progress! Your adherence rate is excellent. Keep maintaining this consistent schedule.");
    } else if (adherenceRate > 0.75) {
        insights.push("Good consistency, but there is room to improve. Aim for a target adherence rate of 90% or higher.");
    } else {
        insights.push("Your adherence is currently below 75%. AI recommends automating reminders or shifting doses to easier slots.");
    }
    
    // Weekday vs Weekend check
    const weekdayRate = (adherenceByDay[1].rate + adherenceByDay[2].rate + adherenceByDay[3].rate + adherenceByDay[4].rate + adherenceByDay[5].rate) / 5;
    const weekendRate = (adherenceByDay[0].rate + adherenceByDay[6].rate) / 2;
    if (weekdayRate - weekendRate > 0.08) {
        insights.push(`Weekend Adherence drop detected: down by ${Math.round((weekdayRate - weekendRate)*100)}%. We recommend setting weekend-specific alarms.`);
    }
    
    // Worst category
    if (adherenceByCategory.length > 0) {
        const worstCat = adherenceByCategory.reduce((min, c) => c.rate < min.rate ? c : min, adherenceByCategory[0]);
        if (worstCat.rate < 0.85) {
            insights.push(`Your adherence for category '${worstCat.category}' is lowest at ${Math.round(worstCat.rate*100)}%. Try tracking side effects.`);
        }
    }
    
    if (avgDelay > 20) {
        insights.push(`Doses are taken average ${Math.round(avgDelay)} minutes late. Try attaching dosing to a fixed daily habit (e.g. brushing teeth).`);
    }
    
    allStats = {
        adherence_rate: adherenceRate,
        avg_delay_minutes: avgDelay,
        logs_taken: takenCount,
        logs_missed: total - takenCount,
        total_logs: total,
        adherence_by_day: adherenceByDay,
        adherence_by_category: adherenceByCategory,
        adherence_by_time: adherenceByTime,
        insights: insights
    };
}

// Render Daily Schedule
function renderSchedule() {
    const listContainer = document.getElementById("schedule-list");
    const pendingBadge = document.getElementById("pending-badge");
    listContainer.innerHTML = "";
    
    if (medications.length === 0) {
        listContainer.innerHTML = `
            <div class="empty-state">
                <i class="fa-solid fa-prescription-bottle-medical"></i>
                <p>No medications scheduled. Add one below to get started!</p>
            </div>
        `;
        pendingBadge.textContent = "0 Pending";
        return;
    }
    
    let pendingCount = 0;
    
    medications.forEach(med => {
        // Find if already logged today
        const log = todayLogs.find(l => l.medication_id === med.id);
        const status = log ? log.status : "pending";
        
        if (status === "pending") pendingCount++;
        
        const cardClass = `schedule-item ${status}`;
        
        // Map category to CSS class
        const catClass = `category-${med.category.replace(' ', '-')}`;
        
        // Define icons
        let iconHtml = '<i class="fa-solid fa-pills"></i>';
        if (med.category === "Cardiovascular") iconHtml = '<i class="fa-solid fa-heart-pulse"></i>';
        else if (med.category === "Vitamin") iconHtml = '<i class="fa-solid fa-seedling"></i>';
        else if (med.category === "Antibiotic") iconHtml = '<i class="fa-solid fa-capsules"></i>';
        else if (med.category === "Pain Relief") iconHtml = '<i class="fa-solid fa-skull-crossbones"></i>';
        
        let actionButtons = "";
        if (status === "pending") {
            actionButtons = `
                <div class="med-actions">
                    <button class="btn btn-sm btn-success" onclick="logMedDose(${med.id}, 'taken')">
                        <i class="fa-solid fa-check"></i> Take
                    </button>
                    <button class="btn btn-sm btn-danger" onclick="logMedDose(${med.id}, 'missed')">
                        <i class="fa-solid fa-xmark"></i> Miss
                    </button>
                </div>
            `;
        } else {
            actionButtons = `
                <span class="badge label-${status === 'taken' ? 'None' : 'Severe'}">
                    ${status === 'taken' ? '<i class="fa-solid fa-circle-check"></i> Taken' : '<i class="fa-solid fa-circle-xmark"></i> Missed'}
                </span>
            `;
        }
        
        const itemHtml = `
            <div class="${cardClass}">
                <div class="med-info-block">
                    <div class="category-icon ${catClass}">
                        ${iconHtml}
                    </div>
                    <div class="med-details">
                        <h4>${med.name}</h4>
                        <p>${med.dosage} &bull; Scheduled for ${formatTime12Hr(med.time)} (${med.frequency})</p>
                    </div>
                </div>
                ${actionButtons}
            </div>
        `;
        listContainer.insertAdjacentHTML("beforeend", itemHtml);
    });
    
    pendingBadge.textContent = `${pendingCount} Pending`;
}

// Log dose event (Taken or Missed)
async function logMedDose(medId, status) {
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    
    if (backendOnline) {
        try {
            const res = await fetch(`${API_BASE_URL}/logs`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    medication_id: medId,
                    status: status,
                    logged_time: timeStr
                })
            });
            if (res.ok) {
                // Cache today's log locally
                const todayStr = now.toISOString().split('T')[0];
                const newLog = { medication_id: medId, status: status, timestamp: now.toISOString(), logged_time: timeStr };
                todayLogs.push(newLog);
                
                // Save cache
                localStorage.setItem('today_logs_cache', JSON.stringify({
                    date: todayStr,
                    logs: todayLogs
                }));
                
                await initData();
            }
        } catch (e) {
            console.error("Failed logging dose on server", e);
        }
    } else {
        // Offline Flow
        const todayStr = now.toISOString().split('T')[0];
        const med = medications.find(m => m.id === medId);
        
        let delay = 0;
        if (status === "taken" && med) {
            const schedHour = parseInt(med.time.split(':')[0]);
            const schedMin = parseInt(med.time.split(':')[1]);
            const schedTotal = schedHour * 60 + schedMin;
            const logTotal = now.getHours() * 60 + now.getMinutes();
            delay = logTotal - schedTotal;
            if (delay < -720) delay += 1440;
            else if (delay > 720) delay -= 1440;
        }
        
        const newLog = {
            medication_id: medId,
            timestamp: now.toISOString(),
            status: status,
            logged_time: timeStr,
            delay_minutes: delay
        };
        
        // Save to LocalStorage
        let localLogs = JSON.parse(localStorage.getItem('sim_logs') || '[]');
        localLogs.push(newLog);
        localStorage.setItem('sim_logs', JSON.stringify(localLogs));
        
        todayLogs.push(newLog);
        
        // Recalculate and re-render
        calculateOfflineStats(localLogs);
        renderSchedule();
        updateProgressRing();
        renderCharts(allStats);
    }
}

// Update the CSS progress circular animation
function updateProgressRing() {
    const totalDoses = medications.length;
    const takenDoses = todayLogs.filter(l => l.status === "taken").length;
    const missedDoses = todayLogs.filter(l => l.status === "missed").length;
    const loggedCount = takenDoses + missedDoses;
    
    document.getElementById("total-doses-count").textContent = totalDoses;
    document.getElementById("taken-doses-count").textContent = takenDoses;
    
    // Adherence percentage overall
    const adherencePct = Math.round(allStats.adherence_rate * 100);
    document.getElementById("overall-adherence-rate").textContent = `${adherencePct}%`;
    
    // Today progress percentage
    const progressPct = totalDoses > 0 ? Math.round((loggedCount / totalDoses) * 100) : 0;
    document.getElementById("progress-percentage").textContent = `${progressPct}%`;
    
    // SVG circular stroke math: circumference is 2 * PI * r = 2 * 3.14159 * 42 = ~263.89
    const circle = document.getElementById("progress-circle");
    const circumference = 263.89;
    const offset = circumference - (progressPct / 100) * circumference;
    circle.style.strokeDashoffset = offset;
}

// Renders the data science insights panel
function renderInsights(insights) {
    const container = document.getElementById("insights-container");
    container.innerHTML = "";
    
    if (!insights || insights.length === 0) {
        container.innerHTML = `
            <div class="insight-item">
                <i class="fa-solid fa-info-circle text-info"></i>
                <p>Not enough logs to generate ML insights. Log more doses to build confidence.</p>
            </div>
        `;
        return;
    }
    
    insights.forEach(insight => {
        let icon = '<i class="fa-solid fa-brain text-info"></i>';
        if (insight.includes("drops") || insight.includes("lowest") || insight.includes("late")) {
            icon = '<i class="fa-solid fa-triangle-exclamation text-warning"></i>';
        } else if (insight.includes("Outstanding")) {
            icon = '<i class="fa-solid fa-circle-check text-success"></i>';
        }
        
        const html = `
            <div class="insight-item">
                ${icon}
                <p>${insight}</p>
            </div>
        `;
        container.insertAdjacentHTML("beforeend", html);
    });
}

// Render Charts via Chart.js
function renderCharts(stats) {
    renderInsights(stats.insights);
    
    // Prepare Data
    const daysLabels = stats.adherence_by_day.map(d => d.day);
    const daysData = stats.adherence_by_day.map(d => d.rate * 100);
    
    const timesLabels = stats.adherence_by_time.map(t => t.time_slot);
    const timesData = stats.adherence_by_time.map(t => t.rate * 100);
    
    const catLabels = stats.adherence_by_category.map(c => c.category);
    const catData = stats.adherence_by_category.map(c => c.rate * 100);
    
    // Destroy previous charts to avoid redraw issues
    if (chartDays) chartDays.destroy();
    if (chartTimes) chartTimes.destroy();
    if (chartCategories) chartCategories.destroy();
    
    const ctxDays = document.getElementById("chart-days").getContext("2d");
    chartDays = new Chart(ctxDays, {
        type: 'bar',
        data: {
            labels: daysLabels,
            datasets: [{
                label: 'Adherence %',
                data: daysData,
                backgroundColor: 'rgba(0, 242, 254, 0.45)',
                borderColor: 'rgba(0, 242, 254, 0.9)',
                borderWidth: 1.5,
                borderRadius: 6
            }]
        },
        options: getChartOptions()
    });
    
    const ctxTimes = document.getElementById("chart-times").getContext("2d");
    chartTimes = new Chart(ctxTimes, {
        type: 'line',
        data: {
            labels: timesLabels,
            datasets: [{
                label: 'Adherence %',
                data: timesData,
                backgroundColor: 'rgba(180, 80, 255, 0.15)',
                borderColor: 'rgba(180, 80, 255, 0.8)',
                borderWidth: 2,
                fill: true,
                tension: 0.3,
                pointBackgroundColor: 'rgba(180, 80, 255, 1)'
            }]
        },
        options: getChartOptions()
    });
    
    const ctxCats = document.getElementById("chart-categories").getContext("2d");
    chartCategories = new Chart(ctxCats, {
        type: 'radar',
        data: {
            labels: catLabels,
            datasets: [{
                label: 'Adherence %',
                data: catData,
                backgroundColor: 'rgba(0, 230, 118, 0.15)',
                borderColor: 'rgba(0, 230, 118, 0.8)',
                borderWidth: 1.5,
                pointBackgroundColor: 'rgba(0, 230, 118, 1)'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                r: {
                    grid: { color: 'rgba(255, 255, 255, 0.05)' },
                    angleLines: { color: 'rgba(255, 255, 255, 0.05)' },
                    pointLabels: { color: '#8b9bb4', font: { family: 'Outfit', size: 10 } },
                    ticks: { color: '#8b9bb4', backdropColor: 'transparent', max: 100, min: 0, stepSize: 20 }
                }
            }
        }
    });
}

function getChartOptions() {
    return {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
            y: {
                grid: { color: 'rgba(255, 255, 255, 0.05)' },
                ticks: { color: '#8b9bb4', font: { family: 'Outfit' }, max: 100, min: 0 }
            },
            x: {
                grid: { display: false },
                ticks: { color: '#8b9bb4', font: { family: 'Outfit' } }
            }
        }
    };
}

// Setup Interactive Form Listeners
function setupEventListeners() {
    // 1. Add Medication Form
    const form = document.getElementById("add-med-form");
    form.addEventListener("submit", async (e) => {
        e.preventDefault();
        
        const medName = document.getElementById("med-name").value;
        const medDosage = document.getElementById("med-dosage").value;
        const medFrequency = document.getElementById("med-frequency").value;
        const medTime = document.getElementById("med-time").value;
        const medCategory = document.getElementById("med-category").value;
        
        const newMed = {
            name: medName,
            dosage: medDosage,
            frequency: medFrequency,
            time: medTime,
            category: medCategory
        };
        
        if (backendOnline) {
            try {
                const res = await fetch(`${API_BASE_URL}/medications`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(newMed)
                });
                if (res.ok) {
                    form.reset();
                    await initData();
                }
            } catch (e) {
                console.error("Failed posting new medication", e);
            }
        } else {
            // Local Storage Save
            const newLocalMed = {
                id: Date.now(),
                ...newMed,
                active: 1
            };
            medications.push(newLocalMed);
            localStorage.setItem('sim_meds', JSON.stringify(medications));
            form.reset();
            
            // Add a mock dose log to sync charts
            let localLogs = JSON.parse(localStorage.getItem('sim_logs') || '[]');
            calculateOfflineStats(localLogs);
            renderSchedule();
            updateProgressRing();
            renderCharts(allStats);
        }
    });
    
    // 2. AI Drug Interaction Checker Button
    const btnInteraction = document.getElementById("btn-check-interaction");
    btnInteraction.addEventListener("click", async () => {
        const drug1 = document.getElementById("drug1").value.trim().toLowerCase();
        const drug2 = document.getElementById("drug2").value.trim().toLowerCase();
        const resultPanel = document.getElementById("interaction-result");
        
        if (!drug1 || !drug2) {
            alert("Please enter names for both drugs.");
            return;
        }
        
        resultPanel.classList.add("hidden");
        
        if (backendOnline) {
            try {
                const res = await fetch(`${API_BASE_URL}/check-interaction`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ drug1: drug1, drug2: drug2 })
                });
                if (res.ok) {
                    const data = await res.json();
                    showInteractionResult(data, resultPanel);
                }
            } catch (e) {
                console.error("Failed fetching interaction prediction", e);
            }
        } else {
            // Offline Lookup + NLP Keyword Fallback Mock Engine
            let found = OFFLINE_INTERACTIONS.find(pair => 
                (pair.d1 === drug1 && pair.d2 === drug2) || (pair.d1 === drug2 && pair.d2 === drug1)
            );
            
            if (found) {
                showInteractionResult({
                    severity: found.severity,
                    description: found.desc,
                    risk_score: found.severity === "Severe" ? 1.0 : 0.5
                }, resultPanel);
            } else {
                // Heuristics for unknown drugs based on generic keywords
                let score = 0.0;
                let severity = "None";
                let desc = "AI Prediction: No significant interaction detected based on drug profiles. Please consult a doctor to be sure.";
                
                const isBleeder = (name) => name.includes("aspirin") || name.includes("warfarin") || name.includes("clopidogrel") || name.includes("heparin") || name.includes("nsaid") || name.includes("ibuprofen");
                const isBp = (name) => name.includes("lisinopril") || name.includes("propranolol") || name.includes("metoprolol") || name.includes("spironolactone") || name.includes("sildenafil");
                
                if (isBleeder(drug1) && isBleeder(drug2)) {
                    severity = "Moderate";
                    score = 0.65;
                    desc = "AI Heuristic warning: Both substances possess anticoagulant or platelet-inhibiting properties. Concurrent use may increase bleeding risks.";
                } else if (drug1.includes("warfarin") && (drug2.includes("aspirin") || drug2.includes("ibuprofen"))) {
                    severity = "Severe";
                    score = 0.95;
                    desc = "AI Heuristic warning: Severe high bleeding risk combination. Avoid concurrent use without physician guidance.";
                } else if (isBp(drug1) && isBp(drug2)) {
                    severity = "Moderate";
                    score = 0.55;
                    desc = "AI Heuristic warning: Both medications affect blood pressure or electrolytes. Co-administration can cause orthostatic hypotension or potassium shifts.";
                }
                
                showInteractionResult({
                    severity: severity,
                    description: desc,
                    risk_score: score
                }, resultPanel);
            }
        }
    });
    
    // 3. Adherence Risk Predictor Button
    const btnPredict = document.getElementById("btn-predict-adherence");
    btnPredict.addEventListener("click", async () => {
        const hour = parseInt(document.getElementById("pred-time").value);
        const day = parseInt(document.getElementById("pred-day").value);
        const category = document.getElementById("pred-category").value;
        const resultPanel = document.getElementById("prediction-result");
        
        resultPanel.classList.add("hidden");
        
        if (backendOnline) {
            try {
                const res = await fetch(`${API_BASE_URL}/predict-adherence?hour=${hour}&day_of_week=${day}&category=${category}`);
                if (res.ok) {
                    const data = await res.json();
                    showPredictionResult({
                        probability: data.adherence_probability,
                        risk: data.risk_level
                    }, resultPanel);
                }
            } catch (e) {
                console.error("Failed fetching adherence prediction", e);
            }
        } else {
            // Offline Decision Tree simulation
            let prob = 0.85;
            if (category === "Cardiovascular") {
                prob = 0.95;
            } else if (category === "Vitamin") {
                prob = 0.80;
                if (day === 0 || day === 6) prob -= 0.15; // weekend vitamin lag
            } else if (category === "Antibiotic") {
                prob = 0.90;
                if (hour >= 18) prob -= 0.10; // evening antibiotic gap
            } else if (category === "Pain Relief") {
                prob = 0.70;
            }
            
            let risk = "Low Risk";
            if (prob < 0.70) risk = "High Risk";
            else if (prob < 0.85) risk = "Medium Risk";
            
            showPredictionResult({
                probability: prob,
                risk: risk
            }, resultPanel);
        }
    });
    
    // 4. Refresh Button
    document.getElementById("btn-refresh-stats").addEventListener("click", async () => {
        await checkBackendConnection();
        await initData();
    });
    
    // 5. Notifications Toggle Button
    document.getElementById("btn-notifications").addEventListener("click", toggleNotificationsPermission);
    
    // 6. In-App Alarm Toast Actions
    document.getElementById("btn-toast-take").addEventListener("click", () => {
        if (activeAlarmMedId) {
            logMedDose(activeAlarmMedId, 'taken');
            dismissAlarmToast();
        }
    });
    document.getElementById("btn-toast-dismiss").addEventListener("click", dismissAlarmToast);
}

function showInteractionResult(data, panel) {
    panel.className = `interaction-result ${data.severity}`;
    panel.innerHTML = `
        <div class="result-header">
            <h4>Compatibility Analysis</h4>
            <span class="label-${data.severity}">${data.severity} Risk</span>
        </div>
        <div class="result-body">
            <p>${data.description}</p>
            <p style="margin-top:8px; font-size:0.75rem; color:var(--text-muted);">
                AI Confidence Match: <strong>${Math.round(data.risk_score * 100)}%</strong>
            </p>
        </div>
    `;
    panel.classList.remove("hidden");
}

function showPredictionResult(data, panel) {
    const riskClass = data.risk.replace(" ", "-");
    const probPct = Math.round(data.probability * 100);
    
    panel.innerHTML = `
        <div class="result-header">
            <h4>Adherence Forecast</h4>
            <span class="pred-risk-badge ${riskClass}">${data.risk}</span>
        </div>
        <div class="pred-meter-container">
            <div class="result-body">
                Predicted Adherence Likelihood: <strong>${probPct}%</strong>
            </div>
            <div class="pred-meter-bar">
                <div class="pred-meter-fill" style="width: ${probPct}%;"></div>
            </div>
        </div>
        <div class="result-body" style="font-size:0.75rem; color:var(--text-muted);">
            ML Recommendation: ${data.risk === 'High Risk' ? 'Shift this dosage to a high-habit morning slot or use auditory sirens.' : 'A solid schedule slot with minimal predicted compliance barriers.'}
        </div>
    `;
    panel.classList.remove("hidden");
}

// ==========================================
// AI/ML REMINDER & AUDIO ENGINE
// ==========================================

// Initialize Notifications Toggle Status on Load
function initNotificationsUI() {
    const btn = document.getElementById("btn-notifications");
    if (!btn) return;
    
    const permitted = localStorage.getItem("notifications_permitted") === "true";
    if (permitted && Notification.permission === "granted") {
        btn.className = "btn-icon active";
        btn.innerHTML = `<i class="fa-solid fa-bell"></i> Reminders On`;
    } else {
        btn.className = "btn-icon";
        btn.innerHTML = `<i class="fa-solid fa-bell-slash"></i> Reminders Off`;
        localStorage.setItem("notifications_permitted", "false");
    }
}

// Request and toggle Browser Push Notifications
async function toggleNotificationsPermission() {
    const btn = document.getElementById("btn-notifications");
    const permitted = localStorage.getItem("notifications_permitted") === "true";
    
    if (!permitted) {
        const permission = await Notification.requestPermission();
        if (permission === "granted") {
            localStorage.setItem("notifications_permitted", "true");
            btn.className = "btn-icon active";
            btn.innerHTML = `<i class="fa-solid fa-bell"></i> Reminders On`;
            // Play a synthetic sound chime as confirmation
            playNotificationSound();
        } else {
            alert("Notification permission was not granted. Please enable notifications in your browser settings.");
        }
    } else {
        localStorage.setItem("notifications_permitted", "false");
        btn.className = "btn-icon";
        btn.innerHTML = `<i class="fa-solid fa-bell-slash"></i> Reminders Off`;
    }
}

// Play synthetic notification chime via Web Audio API (No downloads, 100% offline)
function playNotificationSound() {
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        
        // Tone 1: C5
        const osc1 = ctx.createOscillator();
        const gain1 = ctx.createGain();
        osc1.connect(gain1);
        gain1.connect(ctx.destination);
        osc1.frequency.value = 523.25; 
        gain1.gain.setValueAtTime(0.15, ctx.currentTime);
        gain1.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
        osc1.start(ctx.currentTime);
        osc1.stop(ctx.currentTime + 0.15);
        
        // Tone 2: E5 (played slightly later for a clean double chime)
        const osc2 = ctx.createOscillator();
        const gain2 = ctx.createGain();
        osc2.connect(gain2);
        gain2.connect(ctx.destination);
        osc2.frequency.value = 659.25; 
        gain2.gain.setValueAtTime(0.15, ctx.currentTime + 0.12);
        gain2.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
        osc2.start(ctx.currentTime + 0.12);
        osc2.stop(ctx.currentTime + 0.35);
    } catch (e) {
        console.warn("Web Audio API blocked by browser policy. Click user interface first.", e);
    }
}

// Background reminder check loop (executes every 15s)
function checkDoseReminders() {
    const now = new Date();
    const currentHourMin = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const todayStr = now.toISOString().split('T')[0];
    
    // Clear reminder trigger cache at midnight
    if (currentHourMin === "00:00") {
        triggeredReminders.clear();
    }
    
    medications.forEach(med => {
        // If scheduled time matches current time, not triggered yet, and not logged today
        if (med.time === currentHourMin && !triggeredReminders.has(med.id)) {
            // Check if already logged
            const alreadyLogged = todayLogs.some(l => l.medication_id === med.id);
            if (!alreadyLogged) {
                triggerReminderAlert(med);
            }
        }
    });
}

// Trigger notification and alarm alert
function triggerReminderAlert(med) {
    triggeredReminders.add(med.id);
    
    // 1. Play synthesized beep
    playNotificationSound();
    
    // 2. Show native browser notification if enabled
    const permitted = localStorage.getItem("notifications_permitted") === "true";
    if (permitted && Notification.permission === "granted") {
        new Notification(`Medication Due: ${med.name}`, {
            body: `It's time to take your ${med.name} (${med.dosage}) scheduled for ${formatTime12Hr(med.time)}.`,
            tag: `med-due-${med.id}`
        });
    }
    
    // 3. Show in-app alarm banner
    showAlarmToast(med);
}

// Render in-app notification toast overlay
function showAlarmToast(med) {
    activeAlarmMedId = med.id;
    
    const toast = document.getElementById("alarm-toast");
    document.getElementById("alarm-title").textContent = `Medication Alert: ${med.name}`;
    document.getElementById("alarm-desc").textContent = `Dose: ${med.dosage} is scheduled for ${formatTime12Hr(med.time)}.`;
    
    toast.classList.remove("hidden");
}

// Dismiss in-app alarm toast
function dismissAlarmToast() {
    const toast = document.getElementById("alarm-toast");
    toast.classList.add("hidden");
    activeAlarmMedId = null;
}
