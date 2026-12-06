export function restartSceneIfEnded(scene, ended) {
  if (!ended) return false;
  scene.restart();
  return true;
}
