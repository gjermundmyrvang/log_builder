import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

// We use millimetres internally to keep measurements precise and consistent.
const project = {
  material: {
    widthMm: 40,
    heightMm: 40,
  },
  logs: [],
};

const addLogForm = document.querySelector("#add-log-form");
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
const previewElement = document.querySelector("#three-preview");

let renderLogsInThreeScene = () => {};

function getTotalLengthMm(logs) {
  return logs.reduce((totalMm, log) => totalMm + log.lengthMm, 0);
}

function showFormError(message) {
  formError.textContent = message;
  formError.hidden = false;
}

function clearFormError() {
  formError.textContent = "";
  formError.hidden = true;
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
  const direction = getDirectionVector(log.direction);

  return {
    x: log.start.x + direction.x * log.lengthMm * position,
    y: log.start.y + direction.y * log.lengthMm * position,
    z: log.start.z + direction.z * log.lengthMm * position,
  };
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
    directionSelect.disabled = false;
    return;
  }

  parentLogSelect.disabled = false;
  connectionPositionSelect.disabled = false;

  for (const [index, log] of project.logs.entries()) {
    const option = document.createElement("option");
    option.value = log.id;
    option.textContent = `Log ${index + 1} (${log.lengthMm} mm)`;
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
      `Log ${index + 1}: ${log.lengthMm} mm, ${log.direction.toUpperCase()} direction — ` +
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

function renderProject() {
  const totalLengthMm = getTotalLengthMm(project.logs);
  const totalLengthMetres = totalLengthMm / 1000;

  document.querySelector("#width-mm").textContent = project.material.widthMm;
  document.querySelector("#height-mm").textContent = project.material.heightMm;
  document.querySelector("#log-count").textContent = project.logs.length;
  document.querySelector("#total-length").textContent =
    `${totalLengthMetres.toFixed(2)} m`;

  undoButton.disabled = project.logs.length === 0;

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

  // 20,000 mm = 20 m wide grid, divided into 100 squares of 200 mm each.
  const grid = new THREE.GridHelper(20_000, 100, 0x555555, 0xaaaaaa);

  scene.add(grid);

  const axes = new THREE.AxesHelper(1000);
  scene.add(axes);

  const ambientLight = new THREE.AmbientLight(0xffffff, 1.5);
  scene.add(ambientLight);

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

    // Size is expressed in the same millimetre-based scene units as the logs.
    label.scale.set(180, 68, 1);
    label.renderOrder = 1;

    return label;
  }

  function clearLogMeshes() {
    while (logGroup.children.length > 0) {
      const logVisual = logGroup.children[0];

      logVisual.traverse((object) => {
        // Each text label owns a canvas texture and material.
        if (object.isSprite) {
          object.material.map.dispose();
          object.material.dispose();
        }

        // Only dispose the BoxGeometry created specifically for a log.
        if (object.userData.isLogMesh) {
          object.geometry.dispose();
        }
      });

      logGroup.remove(logVisual);
    }
  }

  function createLogGeometry(log) {
    const { widthMm, heightMm } = project.material;

    if (log.direction === "x") {
      return new THREE.BoxGeometry(log.lengthMm, heightMm, widthMm);
    }

    if (log.direction === "y") {
      return new THREE.BoxGeometry(widthMm, log.lengthMm, widthMm);
    }

    return new THREE.BoxGeometry(widthMm, heightMm, log.lengthMm);
  }

  function renderLogs() {
    clearLogMeshes();

    for (const [index, log] of project.logs.entries()) {
      const geometry = createLogGeometry(log);
      const mesh = new THREE.Mesh(geometry, logMaterial);
      mesh.userData.isLogMesh = true;

      const direction = getDirectionVector(log.direction);

      const start = new THREE.Vector3(log.start.x, log.start.y, log.start.z);

      const end = new THREE.Vector3(
        log.start.x + direction.x * log.lengthMm,
        log.start.y + direction.y * log.lengthMm,
        log.start.z + direction.z * log.lengthMm,
      );

      const centre = new THREE.Vector3(
        log.start.x + (direction.x * log.lengthMm) / 2,
        log.start.y + (direction.y * log.lengthMm) / 2,
        log.start.z + (direction.z * log.lengthMm) / 2,
      );

      mesh.position.copy(centre);

      // Keep all visual elements belonging to this log together.
      const logVisual = new THREE.Group();
      logVisual.add(mesh);

      // Green sphere: beginning of the log.
      const startMarker = new THREE.Mesh(
        endpointMarkerGeometry,
        startMarkerMaterial,
      );
      startMarker.position.copy(start);
      logVisual.add(startMarker);

      // Red sphere: end of the log.
      const endMarker = new THREE.Mesh(
        endpointMarkerGeometry,
        endMarkerMaterial,
      );
      endMarker.position.copy(end);
      logVisual.add(endMarker);

      // The labels are offset upward so they do not sit directly inside the timber.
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

connectionPositionSelect.addEventListener("change", () => {
  customPositionContainer.hidden = connectionPositionSelect.value !== "custom";
});

addLogForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const lengthMm = Number(logLengthInput.value);

  if (!Number.isInteger(lengthMm) || lengthMm <= 0) {
    showFormError("Enter a whole-number length greater than 0 mm.");
    return;
  }

  let connectionPosition = 0;
  let start;

  if (project.logs.length === 0) {
    // The first log starts at the origin and rests on the ground grid.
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

    start = getPointOnLog(parentLog, connectionPosition);
  }

  project.logs.push({
    id: crypto.randomUUID(),
    lengthMm,
    direction: directionSelect.value,
    start,
    parentLogId: project.logs.length === 0 ? null : parentLogSelect.value,
    connectionPosition: project.logs.length === 0 ? null : connectionPosition,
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

renderProject();
createThreePreview();
