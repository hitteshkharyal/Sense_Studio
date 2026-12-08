import io,uuid
from pathlib import Path
import numpy as np, joblib
from PIL import Image
import librosa
from fastapi import APIRouter,Depends,File,Form,HTTPException,UploadFile
from pydantic import BaseModel,Field
from sqlalchemy import Integer,String,Text,ForeignKey,JSON,select
from sqlalchemy.orm import Mapped,mapped_column,Session
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC
from sklearn.ensemble import RandomForestClassifier
from sklearn.neighbors import KNeighborsClassifier
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score
from .main import Base,engine,SessionLocal,MODELS,Project,User,db_session
from .auth import require_user
router=APIRouter(prefix="/api/projects",tags=["image-audio-pose"])
class FeatureSample(Base):
 __tablename__="feature_samples"
 id:Mapped[int]=mapped_column(Integer,primary_key=True)
 project_id:Mapped[int]=mapped_column(ForeignKey("projects.id",ondelete="CASCADE"),index=True)
 label:Mapped[str]=mapped_column(String(120))
 modality:Mapped[str]=mapped_column(String(20))
 vector:Mapped[list]=mapped_column(JSON)
class FeatureModel(Base):
 __tablename__="feature_models"
 id:Mapped[int]=mapped_column(Integer,primary_key=True)
 project_id:Mapped[int]=mapped_column(ForeignKey("projects.id",ondelete="CASCADE"),index=True)
 algorithm:Mapped[str]=mapped_column(String(80))
 artifact:Mapped[str]=mapped_column(Text)
 metrics:Mapped[dict]=mapped_column(JSON)
 sample_count:Mapped[int]=mapped_column(Integer)
Base.metadata.create_all(engine)
def getdb():
 d=SessionLocal()
 try: yield d
 finally: d.close()
def project(pid,d,user):
 p=d.get(Project,pid)
 if not p or p.owner_id!=user.id: raise HTTPException(404,"Project not found")
 return p
def put(pid,label,kind,vector,d):
 d.add(FeatureSample(project_id=pid,label=label.strip(),modality=kind,vector=vector));d.commit()
 return {"saved":True,"label":label,"feature_count":len(vector)}
def image_features(raw):
 try: return (np.asarray(Image.open(io.BytesIO(raw)).convert("L").resize((32,32)),dtype=np.float32).reshape(-1)/255).tolist()
 except Exception as e: raise HTTPException(400,f"Invalid image: {e}")
def audio_features(raw):
 try:
  y,sr=librosa.load(io.BytesIO(raw),sr=16000,mono=True,duration=8)
  if len(y)<4000: raise ValueError("Audio must be at least 0.25 seconds")
  m=librosa.feature.mfcc(y=y,sr=sr,n_mfcc=20)
  return np.concatenate([m.mean(axis=1),m.std(axis=1)]).astype(float).tolist()
 except Exception as e: raise HTTPException(400,f"Could not decode audio: {e}")
@router.post("/{pid}/samples/image")
async def image_sample(pid:int,label:str=Form(...),file:UploadFile=File(...),d:Session=Depends(getdb),user:User=Depends(require_user)):
 if project(pid,d,user).task_type!="image": raise HTTPException(400,"Not an Image Studio project")
 if file.content_type not in ("image/jpeg","image/png","image/webp"): raise HTTPException(415,"Use JPG, PNG or WEBP")
 raw=await file.read()
 if len(raw)>8*1024*1024: raise HTTPException(413,"Image limit is 8 MB")
 return put(pid,label,"image",image_features(raw),d)
@router.post("/{pid}/samples/audio")
async def audio_sample(pid:int,label:str=Form(...),file:UploadFile=File(...),d:Session=Depends(getdb),user:User=Depends(require_user)):
 if project(pid,d,user).task_type!="audio": raise HTTPException(400,"Not an Audio Studio project")
 raw=await file.read()
 if len(raw)>15*1024*1024: raise HTTPException(413,"Audio limit is 15 MB")
 return put(pid,label,"audio",audio_features(raw),d)
class PoseSample(BaseModel):
 label:str=Field(min_length=1,max_length=120)
 landmarks:list[float]=Field(min_length=99,max_length=132)
@router.post("/{pid}/samples/pose")
def pose_sample(pid:int,data:PoseSample,d:Session=Depends(getdb),user:User=Depends(require_user)):
 if project(pid,d,user).task_type!="pose": raise HTTPException(400,"Not a Pose Studio project")
 if len(data.landmarks) not in (99,132) or not np.isfinite(data.landmarks).all(): raise HTTPException(400,"Expected 33 finite landmark points")
 return put(pid,data.label,"pose",data.landmarks,d)
class TrainData(BaseModel):
 algorithm:str="Random Forest"
@router.post("/{pid}/train-multimodal")
def train(pid:int,data:TrainData,d:Session=Depends(getdb),user:User=Depends(require_user)):
 p=project(pid,d,user)
 if p.task_type not in ("image","audio","pose"): raise HTTPException(400,"Use NLP training for text projects")
 rows=d.scalars(select(FeatureSample).where(FeatureSample.project_id==pid)).all()
 labels=[r.label for r in rows]; classes=set(labels)
 if len(classes)<2 or min(labels.count(c) for c in classes)<2: raise HTTPException(400,"Add at least two samples for each of two classes")
 X=np.asarray([r.vector for r in rows],dtype=np.float32)
 if len({len(x) for x in X})!=1: raise HTTPException(400,"Feature lengths do not match")
 estimators={"SVM":SVC(probability=True,class_weight="balanced"),"Random Forest":RandomForestClassifier(n_estimators=160,class_weight="balanced",random_state=42),"KNN":KNeighborsClassifier(n_neighbors=min(3,len(rows)))}
 if data.algorithm not in estimators: raise HTTPException(400,"Choose SVM, Random Forest or KNN")
 model=Pipeline([("scale",StandardScaler()),("classifier",estimators[data.algorithm])])
 metrics={"accuracy":None,"evaluation":"not_available_small_dataset"}
 if len(rows)>=max(10,len(classes)*4):
  a,b,c,e=train_test_split(X,labels,test_size=max(.2,len(classes)/len(rows)),random_state=42,stratify=labels)
  model.fit(a,c);metrics={"accuracy":float(accuracy_score(e,model.predict(b))),"evaluation":"stratified_holdout"}
 model.fit(X,labels);path=MODELS/f"feature_{pid}_{uuid.uuid4().hex}.joblib";joblib.dump(model,path)
 rec=FeatureModel(project_id=pid,algorithm=data.algorithm,artifact=str(path),metrics=metrics,sample_count=len(rows));d.add(rec);p.status="ready";d.commit();d.refresh(rec)
 return {"model_id":rec.id,"algorithm":rec.algorithm,"samples":len(rows),"metrics":metrics,"status":"completed"}
class PredictData(BaseModel):
 features:list[float]=Field(min_length=3,max_length=300)
@router.post("/{pid}/predict-features")
def predict(pid:int,data:PredictData,d:Session=Depends(getdb),user:User=Depends(require_user)):
 project(pid,d,user);m=d.scalars(select(FeatureModel).where(FeatureModel.project_id==pid).order_by(FeatureModel.id.desc())).first()
 if not m: raise HTTPException(404,"Train a model first")
 if not Path(m.artifact).exists(): raise HTTPException(410,"Model file missing")
 model=joblib.load(m.artifact);x=np.asarray(data.features,dtype=np.float32).reshape(1,-1)
 if x.shape[1]!=model.n_features_in_: raise HTTPException(400,"Feature vector has the wrong length")
 pred=str(model.predict(x)[0]);return {"prediction":pred,"confidence":float(np.max(model.predict_proba(x)[0])),"model_id":m.id}
@router.get("/{pid}/samples/summary")
def summary(pid:int,d:Session=Depends(getdb),user:User=Depends(require_user)):
 p=project(pid,d,user);rows=d.scalars(select(FeatureSample).where(FeatureSample.project_id==pid)).all();counts={}
 for r in rows: counts[r.label]=counts.get(r.label,0)+1
 return {"total":len(rows),"classes":counts,"modality":p.task_type}

@router.post("/{pid}/predict-upload")
async def predict_upload(pid:int,file:UploadFile=File(...),d:Session=Depends(getdb),user:User=Depends(require_user)):
 p=project(pid,d,user)
 if p.task_type not in ("image","audio"): raise HTTPException(400,"Upload prediction is available for image and audio projects")
 raw=await file.read()
 if len(raw)>15*1024*1024: raise HTTPException(413,"File exceeds 15 MB")
 rows=d.scalars(select(FeatureModel).where(FeatureModel.project_id==pid).order_by(FeatureModel.id.desc())).first()
 if not rows: raise HTTPException(404,"Train a model first")
 if not Path(rows.artifact).exists(): raise HTTPException(410,"Model file missing")
 if p.task_type=="image":
  if file.content_type not in ("image/jpeg","image/png","image/webp"): raise HTTPException(415,"Use JPG, PNG or WEBP")
  features=image_features(raw)
 else: features=audio_features(raw)
 model=joblib.load(rows.artifact);x=np.asarray(features,dtype=np.float32).reshape(1,-1)
 pred=str(model.predict(x)[0])
 return {"prediction":pred,"confidence":float(np.max(model.predict_proba(x)[0])),"model_id":rows.id}
