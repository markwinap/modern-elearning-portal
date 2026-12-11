interface CachedCourseInput {
  slug: string;
  title: string;
  description: string | null;
  teacherName: string | null;
}

const DB_NAME = "modern-elearning-offline";
const DB_VERSION = 1;
const COURSE_STORE = "courses";

function dbError(request: IDBRequest | IDBOpenDBRequest): Error {
  return new Error(request.error?.message ?? "IndexedDB request failed");
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(dbError(request));
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(COURSE_STORE)) {
        db.createObjectStore(COURSE_STORE, { keyPath: "slug" });
      }
    };
  });
}

export async function saveCourseForOffline(course: CachedCourseInput) {
  if (typeof indexedDB === "undefined") return;
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(COURSE_STORE, "readwrite");
    const store = tx.objectStore(COURSE_STORE);
    const request = store.put({ ...course, cachedAt: Date.now() });
    request.onerror = () => reject(dbError(request));
    request.onsuccess = () => resolve();
  });
}
