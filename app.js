import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const project = {
  material: {
    widthMm: 40,
    heightMm: 40,
  },

  // Parameters are stored in millimetres.
  parameters: [],

  logs: [],
};

const addParameterForm = document.querySelector("#add-parameter-form");
const parameterNameInput = document.querySelector("#parameter-name");
const parameterValueInput = document.querySelector("#parameter-value-mm");
const parameterError = document.querySelector("#parameter-error");
const parameterList = document.querySelector("#parameter-list");

const addLogForm = document.querySelector("#add-log-form");
const logLengthSourceSelect = document.querySelector("#log-length-source");
const fixedLengthContainer = document.querySelector("#fixed-length-container");
const logLengthInput = document.querySelector("#log-length-mm");

const parentLogSelect = document.querySelector("#parent-log-id");
const connectionPositionSelect = document.querySelector("#connection-position");
const customPositionContainer = document.querySelector(
  "#custom-position-container",
);
const customPositionPercentInput = document.querySelector(
  "#custom-position-percent",
);
const directionSelect = document.querySelector("#log-direction");

const formError = document.querySelector("#form-error");
const logList = document.querySelector("#log-list");
const undoButton = document.querySelector("#undo-button");
const exportCutListButton = document.querySelector("#export-cut-list-button");
const exportAssemblyGuideButton = document.querySelector(
  "#export-assembly-guide-button",
);

const previewElement = document.querySelector("#three-preview");

let renderLogsInThreeScene = () => {};

/*
A log uses either:

{
  fixedLengthMm: 800,
  lengthParameterId: null
}

or:

{
  fixedLengthMm: null,
  lengthParameterId: "..."
}
*/

function getParameterById(parameterId) {
  return project.parameters.find((parameter) => parameter.id === parameterId);
}

function getLogLengthMm(log) {
  if (log.lengthParameterId !== null) {
    const parameter = getParameterById(log.lengthParameterId);

    if (!parameter) {
      return 0;
    }

    return parameter.valueMm;
  }

  return log.fixedLengthMm;
}

function getTotalLengthMm(logs) {
  return logs.reduce((totalMm, log) => {
    return totalMm + getLogLengthMm(log);
  }, 0);
}

function getDirectionVector(direction) {
  const vectors = {
    x: { x: 1, y: 0, z: 0 },
    y: { x: 0, y: 1, z: 0 },
    z: { x: 0, y: 0, z: 1 },
  };

  return vectors[direction];
}

function getPointOnLog(log, position) {
  const start = getLogStart(log);
  const direction = getDirectionVector(log.direction);
  const lengthMm = getLogLengthMm(log);

  return {
    x: start.x + direction.x * lengthMm * position,
    y: start.y + direction.y * lengthMm * position,
    z: start.z + direction.z * lengthMm * position,
  };
}

/*
For a base log, start is stored directly.

For connected logs, start is calculated from its parent every time.
This is what makes the whole structure update when a parameter changes.
*/
function getLogStart(log) {
  if (log.parentLogId === null) {
    return log.start;
  }

  const parentLog = project.logs.find(
    (candidate) => candidate.id === log.parentLogId,
  );

  if (!parentLog) {
    return log.start;
  }

  return getPointOnLog(parentLog, log.connectionPosition);
}

function showFormError(message) {
  formError.textContent = message;
  formError.hidden = false;
}

function clearFormError() {
  formError.textContent = "";
  formError.hidden = true;
}

function showParameterError(message) {
  parameterError.textContent = message;
  parameterError.hidden = false;
}

function clearParameterError() {
  parameterError.textContent = "";
  parameterError.hidden = true;
}

function getLengthDescription(log) {
  if (log.lengthParameterId !== null) {
    const parameter = getParameterById(log.lengthParameterId);

    if (parameter) {
      return `${parameter.name} = ${parameter.valueMm} mm`;
    }
  }

  return `${getLogLengthMm(log)} mm`;
}

function getConnectionDescription(log) {
  if (log.parentLogId === null) {
    return "Base log";
  }

  const parentIndex = project.logs.findIndex(
    (candidate) => candidate.id === log.parentLogId,
  );

  return `Connected to Log ${parentIndex + 1} at ${(log.connectionPosition * 100).toFixed(0)}%`;
}

function deleteParameter(parameterId) {
  const isUsedByALog = project.logs.some(
    (log) => log.lengthParameterId === parameterId,
  );

  if (isUsedByALog) {
    showParameterError(
      "This parameter is used by one or more logs and cannot be deleted.",
    );
    return;
  }

  project.parameters = project.parameters.filter(
    (parameter) => parameter.id !== parameterId,
  );

  clearParameterError();
  renderProject();
}

function deleteLog(logId) {
  const hasConnectedLogs = project.logs.some(
    (log) => log.parentLogId === logId,
  );

  if (hasConnectedLogs) {
    showFormError(
      "Delete connected logs before deleting the log they attach to.",
    );
    return;
  }

  project.logs = project.logs.filter((log) => log.id !== logId);

  clearFormError();
  renderProject();
}

function renderParameterList() {
  parameterList.replaceChildren();

  for (const parameter of project.parameters) {
    const item = document.createElement("li");
    item.className = "parameter-row";

    const name = document.createElement("strong");
    name.textContent = `${parameter.name}:`;

    const valueInput = document.createElement("input");
    valueInput.type = "number";
    valueInput.min = "1";
    valueInput.step = "1";
    valueInput.value = parameter.valueMm;
    valueInput.setAttribute(
      "aria-label",
      `${parameter.name} value in millimetres`,
    );

    valueInput.addEventListener("change", () => {
      const valueMm = Number(valueInput.value);

      if (!Number.isInteger(valueMm) || valueMm <= 0) {
        showParameterError(
          "Parameter values must be whole numbers above 0 mm.",
        );
        valueInput.value = parameter.valueMm;
        return;
      }

      parameter.valueMm = valueMm;
      clearParameterError();
      renderProject();
    });

    const unit = document.createElement("span");
    unit.textContent = "mm";

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.textContent = "Delete";
    deleteButton.addEventListener("click", () => {
      deleteParameter(parameter.id);
    });

    item.append(name, valueInput, unit, deleteButton);
    parameterList.append(item);
  }
}

function renderLengthSourceOptions() {
  const previousValue = logLengthSourceSelect.value;

  logLengthSourceSelect.replaceChildren();

  const fixedOption = document.createElement("option");
  fixedOption.value = "fixed";
  fixedOption.textContent = "Fixed length";
  logLengthSourceSelect.append(fixedOption);

  for (const parameter of project.parameters) {
    const option = document.createElement("option");
    option.value = parameter.id;
    option.textContent = `${parameter.name} (${parameter.valueMm} mm)`;
    logLengthSourceSelect.append(option);
  }

  const valueStillExists = [...logLengthSourceSelect.options].some(
    (option) => option.value === previousValue,
  );

  logLengthSourceSelect.value = valueStillExists ? previousValue : "fixed";

  updateFixedLengthVisibility();
}

function updateFixedLengthVisibility() {
  const usesFixedLength = logLengthSourceSelect.value === "fixed";

  fixedLengthContainer.hidden = !usesFixedLength;
  logLengthInput.required = usesFixedLength;
}

function renderParentLogOptions() {
  const previousValue = parentLogSelect.value;

  parentLogSelect.replaceChildren();

  if (project.logs.length === 0) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "No log — create base log";
    parentLogSelect.append(option);

    parentLogSelect.disabled = true;
    connectionPositionSelect.disabled = true;
    return;
  }

  parentLogSelect.disabled = false;
  connectionPositionSelect.disabled = false;

  for (const [index, log] of project.logs.entries()) {
    const option = document.createElement("option");
    option.value = log.id;
    option.textContent = `Log ${index + 1} (${getLogLengthMm(log)} mm)`;
    parentLogSelect.append(option);
  }

  if (project.logs.some((log) => log.id === previousValue)) {
    parentLogSelect.value = previousValue;
  }
}

function renderLogList() {
  logList.replaceChildren();

  for (const [index, log] of project.logs.entries()) {
    const item = document.createElement("li");

    const description = document.createElement("span");
    description.textContent =
      `Log ${index + 1}: ${getLengthDescription(log)}, ` +
      `${log.direction.toUpperCase()} direction — ` +
      getConnectionDescription(log);

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.textContent = "Delete";
    deleteButton.addEventListener("click", () => {
      deleteLog(log.id);
    });

    item.append(description, " ", deleteButton);
    logList.append(item);
  }
}

function escapeCsvValue(value) {
  const text = String(value);

  // CSV fields containing commas, quotation marks, or new lines must be quoted.
  if (/[",\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }

  return text;
}

function downloadCsv(filename, rows) {
  const csv = rows.map((row) => row.map(escapeCsvValue).join(",")).join("\n");

  const blob = new Blob([csv], {
    type: "text/csv;charset=utf-8",
  });

  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = filename;

  document.body.append(link);
  link.click();
  link.remove();

  URL.revokeObjectURL(url);
}

function getLengthSourceDescription(log) {
  if (log.lengthParameterId !== null) {
    const parameter = getParameterById(log.lengthParameterId);

    return parameter ? `Parameter: ${parameter.name}` : "Missing parameter";
  }

  return "Fixed length";
}

function getConnectionPointDescription(log) {
  if (log.parentLogId === null) {
    return "Base log";
  }

  const percent = log.connectionPosition * 100;

  if (percent === 0) {
    return "Start (0%)";
  }

  if (percent === 50) {
    return "Middle (50%)";
  }

  if (percent === 100) {
    return "End (100%)";
  }

  return `Custom (${percent}%)`;
}

function exportCutList() {
  // Key: resolved length in millimetres.
  // Value: number of logs with that length.
  const quantitiesByLength = new Map();

  for (const log of project.logs) {
    const lengthMm = getLogLengthMm(log);

    quantitiesByLength.set(
      lengthMm,
      (quantitiesByLength.get(lengthMm) ?? 0) + 1,
    );
  }

  const rows = [
    ["Length (mm)", "Quantity", "Total length (mm)", "Total length (m)"],
  ];

  const lengthsMm = [...quantitiesByLength.keys()].sort((a, b) => a - b);

  for (const lengthMm of lengthsMm) {
    const quantity = quantitiesByLength.get(lengthMm);
    const totalLengthMm = lengthMm * quantity;

    rows.push([
      lengthMm,
      quantity,
      totalLengthMm,
      (totalLengthMm / 1000).toFixed(2),
    ]);
  }

  const totalLengthMm = getTotalLengthMm(project.logs);

  rows.push([]);
  rows.push([
    "Overall total",
    "",
    totalLengthMm,
    (totalLengthMm / 1000).toFixed(2),
  ]);

  downloadCsv("log-builder-cut-list.csv", rows);
}

function exportAssemblyGuide() {
  const rows = [
    [
      "Assembly step",
      "Log",
      "Length source",
      "Resolved length (mm)",
      "Direction",
      "Attach to",
      "Connection point",
      "Start X (mm)",
      "Start Y (mm)",
      "Start Z (mm)",
    ],
  ];

  for (const [index, log] of project.logs.entries()) {
    const start = getLogStart(log);

    let parentDescription = "Ground / origin";

    if (log.parentLogId !== null) {
      const parentIndex = project.logs.findIndex(
        (candidate) => candidate.id === log.parentLogId,
      );

      parentDescription =
        parentIndex === -1 ? "Missing parent log" : `Log ${parentIndex + 1}`;
    }

    rows.push([
      index + 1,
      `Log ${index + 1}`,
      getLengthSourceDescription(log),
      getLogLengthMm(log),
      log.direction.toUpperCase(),
      parentDescription,
      getConnectionPointDescription(log),
      start.x.toFixed(0),
      start.y.toFixed(0),
      start.z.toFixed(0),
    ]);
  }

  downloadCsv("log-builder-assembly-guide.csv", rows);
}

function renderProject() {
  const totalLengthMm = getTotalLengthMm(project.logs);
  const totalLengthMetres = totalLengthMm / 1000;

  document.querySelector("#width-mm").textContent = project.material.widthMm;
  document.querySelector("#height-mm").textContent = project.material.heightMm;
  document.querySelector("#log-count").textContent = project.logs.length;
  document.querySelector("#total-length").textContent =
    `${totalLengthMetres.toFixed(2)} m`;

  undoButton.disabled = project.logs.length === 0;

  const hasLogs = project.logs.length > 0;

  exportCutListButton.disabled = !hasLogs;
  exportAssemblyGuideButton.disabled = !hasLogs;

  renderParameterList();
  renderLengthSourceOptions();
  renderParentLogOptions();
  renderLogList();
  renderLogsInThreeScene();
}

function createThreePreview() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf5f5f5);

  const camera = new THREE.PerspectiveCamera(
    45,
    previewElement.clientWidth / previewElement.clientHeight,
    1,
    100_000,
  );

  camera.position.set(2000, 1600, 2000);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  previewElement.append(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(500, 0, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;

  const grid = new THREE.GridHelper(20_000, 100, 0x555555, 0xaaaaaa);
  scene.add(grid);

  const axes = new THREE.AxesHelper(1000);
  scene.add(axes);

  scene.add(new THREE.AmbientLight(0xffffff, 1.5));

  const directionalLight = new THREE.DirectionalLight(0xffffff, 1.5);
  directionalLight.position.set(1000, 2000, 1000);
  scene.add(directionalLight);

  const logGroup = new THREE.Group();
  scene.add(logGroup);

  const logMaterial = new THREE.MeshStandardMaterial({
    color: 0xa66a3f,
    roughness: 0.75,
  });

  const startMarkerMaterial = new THREE.MeshStandardMaterial({
    color: 0x1b8f3a,
  });

  const endMarkerMaterial = new THREE.MeshStandardMaterial({
    color: 0xc62828,
  });

  const endpointMarkerGeometry = new THREE.SphereGeometry(25, 16, 16);

  function createTextLabel(text, backgroundColor) {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");

    canvas.width = 256;
    canvas.height = 96;

    context.fillStyle = backgroundColor;
    context.fillRect(0, 0, canvas.width, canvas.height);

    context.fillStyle = "#ffffff";
    context.font = "bold 38px sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(text, canvas.width / 2, canvas.height / 2);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;

    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
    });

    const label = new THREE.Sprite(material);
    label.scale.set(180, 68, 1);
    label.renderOrder = 1;

    return label;
  }

  function clearLogMeshes() {
    while (logGroup.children.length > 0) {
      const logVisual = logGroup.children[0];

      logVisual.traverse((object) => {
        if (object.isSprite) {
          object.material.map.dispose();
          object.material.dispose();
        }

        if (object.userData.isLogMesh) {
          object.geometry.dispose();
        }
      });

      logGroup.remove(logVisual);
    }
  }

  function createLogGeometry(log) {
    const { widthMm, heightMm } = project.material;
    const lengthMm = getLogLengthMm(log);

    if (log.direction === "x") {
      return new THREE.BoxGeometry(lengthMm, heightMm, widthMm);
    }

    if (log.direction === "y") {
      return new THREE.BoxGeometry(widthMm, lengthMm, widthMm);
    }

    return new THREE.BoxGeometry(widthMm, heightMm, lengthMm);
  }

  function renderLogs() {
    clearLogMeshes();

    for (const [index, log] of project.logs.entries()) {
      const lengthMm = getLogLengthMm(log);
      const direction = getDirectionVector(log.direction);
      const startPosition = getLogStart(log);

      const start = new THREE.Vector3(
        startPosition.x,
        startPosition.y,
        startPosition.z,
      );

      const end = new THREE.Vector3(
        start.x + direction.x * lengthMm,
        start.y + direction.y * lengthMm,
        start.z + direction.z * lengthMm,
      );

      const centre = new THREE.Vector3(
        start.x + (direction.x * lengthMm) / 2,
        start.y + (direction.y * lengthMm) / 2,
        start.z + (direction.z * lengthMm) / 2,
      );

      const geometry = createLogGeometry(log);
      const mesh = new THREE.Mesh(geometry, logMaterial);
      mesh.userData.isLogMesh = true;
      mesh.position.copy(centre);

      const logVisual = new THREE.Group();
      logVisual.add(mesh);

      const startMarker = new THREE.Mesh(
        endpointMarkerGeometry,
        startMarkerMaterial,
      );
      startMarker.position.copy(start);
      logVisual.add(startMarker);

      const endMarker = new THREE.Mesh(
        endpointMarkerGeometry,
        endMarkerMaterial,
      );
      endMarker.position.copy(end);
      logVisual.add(endMarker);

      const labelOffset = new THREE.Vector3(0, 100, 0);

      const logLabel = createTextLabel(`Log ${index + 1}`, "#303030");
      logLabel.position.copy(centre).add(labelOffset);
      logVisual.add(logLabel);

      const startLabel = createTextLabel("Start", "#1b8f3a");
      startLabel.position.copy(start).add(labelOffset);
      logVisual.add(startLabel);

      const endLabel = createTextLabel("End", "#c62828");
      endLabel.position.copy(end).add(labelOffset);
      logVisual.add(endLabel);

      logGroup.add(logVisual);
    }
  }

  function resizeRenderer() {
    const width = previewElement.clientWidth;
    const height = previewElement.clientHeight;

    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  }

  function animate() {
    controls.update();
    renderer.render(scene, camera);
    requestAnimationFrame(animate);
  }

  window.addEventListener("resize", resizeRenderer);

  renderLogsInThreeScene = renderLogs;

  resizeRenderer();
  renderLogs();
  animate();
}

addParameterForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const name = parameterNameInput.value.trim();
  const valueMm = Number(parameterValueInput.value);

  const validName = /^[A-Za-z][A-Za-z0-9_-]*$/.test(name);
  const nameAlreadyExists = project.parameters.some(
    (parameter) => parameter.name.toLowerCase() === name.toLowerCase(),
  );

  if (!validName) {
    showParameterError(
      "Use a name beginning with a letter, for example width or legLength.",
    );
    return;
  }

  if (nameAlreadyExists) {
    showParameterError("A parameter with that name already exists.");
    return;
  }

  if (!Number.isInteger(valueMm) || valueMm <= 0) {
    showParameterError("Enter a whole-number value greater than 0 mm.");
    return;
  }

  project.parameters.push({
    id: crypto.randomUUID(),
    name,
    valueMm,
  });

  clearParameterError();
  parameterNameInput.value = "";
  renderProject();
  parameterNameInput.focus();
});

logLengthSourceSelect.addEventListener("change", () => {
  updateFixedLengthVisibility();
});

connectionPositionSelect.addEventListener("change", () => {
  customPositionContainer.hidden = connectionPositionSelect.value !== "custom";
});

addLogForm.addEventListener("submit", (event) => {
  event.preventDefault();

  let fixedLengthMm = null;
  let lengthParameterId = null;

  if (logLengthSourceSelect.value === "fixed") {
    fixedLengthMm = Number(logLengthInput.value);

    if (!Number.isInteger(fixedLengthMm) || fixedLengthMm <= 0) {
      showFormError("Enter a whole-number fixed length greater than 0 mm.");
      return;
    }
  } else {
    lengthParameterId = logLengthSourceSelect.value;

    if (!getParameterById(lengthParameterId)) {
      showFormError("Choose a valid length parameter.");
      return;
    }
  }

  let connectionPosition = 0;
  let parentLogId = null;
  let start;

  if (project.logs.length === 0) {
    start = {
      x: 0,
      y: project.material.heightMm / 2,
      z: 0,
    };
  } else {
    const parentLog = project.logs.find(
      (log) => log.id === parentLogSelect.value,
    );

    if (!parentLog) {
      showFormError("Choose an existing log to connect to.");
      return;
    }

    parentLogId = parentLog.id;

    if (connectionPositionSelect.value === "custom") {
      const percent = Number(customPositionPercentInput.value);

      if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
        showFormError("Enter a whole-number custom position from 0 to 100.");
        return;
      }

      connectionPosition = percent / 100;
    } else {
      connectionPosition = Number(connectionPositionSelect.value);
    }

    // The actual connected position is recalculated dynamically later.
    start = getPointOnLog(parentLog, connectionPosition);
  }

  project.logs.push({
    id: crypto.randomUUID(),
    fixedLengthMm,
    lengthParameterId,
    direction: directionSelect.value,
    start,
    parentLogId,
    connectionPosition: parentLogId === null ? null : connectionPosition,
  });

  clearFormError();
  renderProject();

  logLengthInput.select();
  logLengthInput.focus();
});

undoButton.addEventListener("click", () => {
  project.logs.pop();
  clearFormError();
  renderProject();
});

exportCutListButton.addEventListener("click", exportCutList);

exportAssemblyGuideButton.addEventListener("click", exportAssemblyGuide);

renderProject();
createThreePreview();
