import os,re,uuid
from dotenv import load_dotenv
load_dotenv()
from pathlib import Path
from datetime import datetime,timezone
from typing import Literal
import joblib
from fastapi import FastAPI,Depends,HTTPException
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel,Field
from sqlalchemy import create_engine,String,Text,DateTime,ForeignKey,Integer,JSON,select
from sqlalchemy.orm import DeclarativeBase,Mapped,mapped_column,relationship,sessionmaker,Session
from .rate_limit import enforce_api_rate_limit
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.pipeline import Pipeline
from sklearn.naive_bayes import MultinomialNB
from sklearn.linear_model import LogisticRegression
from sklearn.svm import LinearSVC
from sklearn.ensemble import RandomForestClassifier
from sklearn.neighbors import KNeighborsClassifier
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score,precision_recall_fscore_support
DB=os.getenv("DATABASE_URL","").strip()
if not DB:
 raise RuntimeError("DATABASE_URL is required; configure a PostgreSQL connection URI in backend/.env")
if "<DB_PASSWORD>" in DB:
 raise RuntimeError("Replace the DATABASE_URL password placeholder in backend/.env")
if DB.startswith("postgres://"): DB=DB.replace("postgres://","postgresql+psycopg://",1)
elif DB.startswith("postgresql://"): DB=DB.replace("postgresql://","postgresql+psycopg://",1)
if not DB.startswith("postgresql+psycopg://"):
 raise RuntimeError("DATABASE_URL must use PostgreSQL with the psycopg driver")
engine=create_engine(DB,pool_pre_ping=True)
SessionLocal=sessionmaker(bind=engine,autoflush=False,expire_on_commit=False)
STORE=Path(os.getenv("STORAGE_DIR","./storage")); MODELS=STORE/"models"; MODELS.mkdir(parents=True,exist_ok=True)
class Base(DeclarativeBase): pass
class User(Base):
 __tablename__="users"
 id:Mapped[int]=mapped_column(Integer,primary_key=True)
 email:Mapped[str]=mapped_column(String(255),unique=True,index=True)
 name:Mapped[str]=mapped_column(String(120))
 password_hash:Mapped[str]=mapped_column(String(512))
 created_at:Mapped[datetime]=mapped_column(DateTime,default=lambda:datetime.now(timezone.utc))
class Project(Base):
 __tablename__="projects"
 id:Mapped[int]=mapped_column(Integer,primary_key=True,index=True)
 owner_id:Mapped[int]=mapped_column(ForeignKey("users.id"),index=True,nullable=False)
 name:Mapped[str]=mapped_column(String(150))
 description:Mapped[str]=mapped_column(Text,default="")
 task_type:Mapped[str]=mapped_column(String(20))
 status:Mapped[str]=mapped_column(String(20),default="draft")
 created_at:Mapped[datetime]=mapped_column(DateTime,default=lambda:datetime.now(timezone.utc))
 classes:Mapped[list["ProjectClass"]]=relationship(back_populates="project",cascade="all, delete-orphan")
 samples:Mapped[list["Sample"]]=relationship(back_populates="project",cascade="all, delete-orphan")
class ProjectClass(Base):
 __tablename__="project_classes"
 id:Mapped[int]=mapped_column(Integer,primary_key=True)
 project_id:Mapped[int]=mapped_column(ForeignKey("projects.id",ondelete="CASCADE"),index=True)
 name:Mapped[str]=mapped_column(String(120))
 project:Mapped[Project]=relationship(back_populates="classes")
class Sample(Base):
 __tablename__="samples"
 id:Mapped[int]=mapped_column(Integer,primary_key=True)
 project_id:Mapped[int]=mapped_column(ForeignKey("projects.id",ondelete="CASCADE"),index=True)
 label:Mapped[str]=mapped_column(String(120))
 text:Mapped[str]=mapped_column(Text)
 created_at:Mapped[datetime]=mapped_column(DateTime,default=lambda:datetime.now(timezone.utc))
 project:Mapped[Project]=relationship(back_populates="samples")
class ModelRecord(Base):
 __tablename__="models"
 id:Mapped[int]=mapped_column(Integer,primary_key=True)
 project_id:Mapped[int]=mapped_column(ForeignKey("projects.id",ondelete="CASCADE"),index=True)
 algorithm:Mapped[str]=mapped_column(String(80))
 artifact:Mapped[str]=mapped_column(Text)
 metrics:Mapped[dict]=mapped_column(JSON,default=dict)
 sample_count:Mapped[int]=mapped_column(Integer)
 created_at:Mapped[datetime]=mapped_column(DateTime,default=lambda:datetime.now(timezone.utc))
def db_session():
 db=SessionLocal()
 try: yield db
 finally: db.close()
def resolve_model_artifact(artifact:str)->Path:
 path=Path(artifact).resolve()
 try: path.relative_to(MODELS.resolve())
 except ValueError: raise HTTPException(410,"Model artifact is outside configured storage")
 if not path.is_file(): raise HTTPException(410,"Model artifact missing; retrain after configuring persistent storage")
 return path
def out(p): return {"id":p.id,"name":p.name,"description":p.description,"task_type":p.task_type,"status":p.status,"created_at":p.created_at.isoformat() if p.created_at else None}
class ProjectIn(BaseModel):
 name:str=Field(min_length=1,max_length=150)
 description:str=""
 task_type:Literal["image","audio","pose","nlp"]
class ClassIn(BaseModel): name:str=Field(min_length=1,max_length=120)
class SamplesIn(BaseModel):
 label:str=Field(min_length=1,max_length=120)
 texts:list[str]=Field(min_length=1,max_length=5000)
class TrainIn(BaseModel):
 algorithm:Literal["Logistic Regression","Naive Bayes","Linear SVM","Random Forest","KNN"]="Logistic Regression"
class PredictIn(BaseModel): text:str=Field(min_length=1,max_length=10000)
app=FastAPI(title="Sense Studio API",version="0.2.0",dependencies=[Depends(enforce_api_rate_limit)])
from .auth import (
 ensure_mail_configured,
 is_superadmin,
 issue_otp,
 require_superadmin,
 router as auth_router,
 require_user,
)
app.include_router(auth_router)
@app.get("/api/admin/users")
def admin_users(db:Session=Depends(db_session),admin:User=Depends(require_superadmin)):
 return [{"id":u.id,"name":u.name,"email":u.email,"is_superadmin":is_superadmin(u)} for u in db.scalars(select(User).order_by(User.id).limit(500)).all()]
@app.post("/api/admin/users/{user_id}/password-reset",status_code=202)
def admin_password_reset(user_id:int,db:Session=Depends(db_session),admin:User=Depends(require_superadmin)):
 ensure_mail_configured()
 target=db.get(User,user_id)
 if not target: raise HTTPException(404,"User not found")
 issue_otp(db,target.email.casefold(),"password_reset")
 return {"message":"A reset code was sent to the user's registered email."}
def owned_project(pid:int,db:Session,user:User):
 p=db.get(Project,pid)
 if not p or p.owner_id!=user.id: raise HTTPException(404,"Project not found")
 return p
origins=[x.strip() for x in os.getenv("CORS_ORIGINS","http://localhost:5173,http://127.0.0.1:5173").split(",") if x.strip()]
app.add_middleware(CORSMiddleware,allow_origins=origins,allow_credentials=True,allow_methods=["*"],allow_headers=["*"])
@app.get("/")
def root(): return {"name":"Sense Studio API","status":"ok","docs":"/docs"}
@app.get("/health")
def health(): return {"status":"healthy"}
@app.get("/api/projects")
def projects(db:Session=Depends(db_session),user:User=Depends(require_user)): return [out(p) for p in db.scalars(select(Project).where(Project.owner_id==user.id).order_by(Project.created_at.desc())).all()]
@app.get("/api/projects/{pid}/classes")
def project_classes(pid:int,db:Session=Depends(db_session),user:User=Depends(require_user)):
 p=owned_project(pid,db,user)
 return [{"id":c.id,"name":c.name} for c in db.scalars(select(ProjectClass).where(ProjectClass.project_id==p.id).order_by(ProjectClass.id)).all()]
@app.post("/api/projects",status_code=201)
def create(payload:ProjectIn,db:Session=Depends(db_session),user:User=Depends(require_user)):
 p=Project(owner_id=user.id,name=payload.name.strip(),description=payload.description.strip(),task_type=payload.task_type);db.add(p);db.commit();db.refresh(p);return out(p)
@app.get("/api/projects/{pid}")
def get_project(pid:int,db:Session=Depends(db_session),user:User=Depends(require_user)):
 p=owned_project(pid,db,user)
 return out(p)
@app.delete("/api/projects/{pid}")
def delete(pid:int,db:Session=Depends(db_session),user:User=Depends(require_user)):
 p=owned_project(pid,db,user)
 for m in db.scalars(select(ModelRecord).where(ModelRecord.project_id==pid)).all(): Path(m.artifact).unlink(missing_ok=True)
 db.delete(p);db.commit();return {"deleted":True}
@app.post("/api/projects/{pid}/classes",status_code=201)
def add_class(pid:int,payload:ClassIn,db:Session=Depends(db_session),user:User=Depends(require_user)):
 p=owned_project(pid,db,user)
 name=payload.name.strip()
 if any(c.name.casefold()==name.casefold() for c in p.classes): raise HTTPException(409,"Class already exists")
 c=ProjectClass(project_id=pid,name=name);db.add(c);db.commit();db.refresh(c);return {"id":c.id,"name":c.name}
@app.post("/api/projects/{pid}/samples/bulk",status_code=201)
def add_samples(pid:int,payload:SamplesIn,db:Session=Depends(db_session),user:User=Depends(require_user)):
 p=owned_project(pid,db,user)
 if p.task_type!="nlp": raise HTTPException(400,"Text samples are supported for NLP projects only")
 label=payload.label.strip()
 if not any(c.name.casefold()==label.casefold() for c in p.classes): db.add(ProjectClass(project_id=pid,name=label))
 clean=[re.sub(r"\s+"," ",x).strip() for x in payload.texts if x.strip()]
 if not clean: raise HTTPException(400,"No non-empty examples")
 db.add_all([Sample(project_id=pid,label=label,text=x) for x in clean]);db.commit();return {"added":len(clean),"label":label}
@app.get("/api/projects/{pid}/nlp/summary")
def nlp_summary(pid:int,db:Session=Depends(db_session),user:User=Depends(require_user)):
 p=owned_project(pid,db,user)
 if p.task_type!="nlp": raise HTTPException(400,"NLP summary is only available for text projects")
 rows=db.scalars(select(Sample).where(Sample.project_id==pid)).all()
 counts={}
 for row in rows: counts[row.label]=counts.get(row.label,0)+1
 return {"total":len(rows),"classes":counts}
def classifier(name):
 return {"Logistic Regression":LogisticRegression(max_iter=1000,class_weight="balanced"),"Naive Bayes":MultinomialNB(),"Linear SVM":LinearSVC(class_weight="balanced"),"Random Forest":RandomForestClassifier(n_estimators=160,class_weight="balanced",random_state=42),"KNN":KNeighborsClassifier(n_neighbors=3)}[name]
@app.post("/api/projects/{pid}/train")
def train(pid:int,payload:TrainIn,db:Session=Depends(db_session),user:User=Depends(require_user)):
 p=owned_project(pid,db,user)
 if p.task_type!="nlp": raise HTTPException(400,"NLP training is implemented in this MVP; other modality trainers are planned.")
 rows=db.scalars(select(Sample).where(Sample.project_id==pid)).all(); texts=[r.text for r in rows]; labels=[r.label for r in rows]; unique=set(labels)
 if len(unique)<2: raise HTTPException(400,"Add examples for at least two classes")
 if min(labels.count(x) for x in unique)<2: raise HTTPException(400,"Add at least two examples per class")
 pipe=Pipeline([("tfidf",TfidfVectorizer(ngram_range=(1,2),max_features=20000,strip_accents="unicode")),("classifier",classifier(payload.algorithm))])
 counts=[labels.count(x) for x in unique]; can_split=len(texts)>=max(10,len(unique)*4) and min(counts)>=2
 if can_split:
  xtr,xte,ytr,yte=train_test_split(texts,labels,test_size=max(.2,len(unique)/len(texts)),random_state=42,stratify=labels);pipe.fit(xtr,ytr);pred=pipe.predict(xte);acc=float(accuracy_score(yte,pred));pr,re,f1,_=precision_recall_fscore_support(yte,pred,average="weighted",zero_division=0);metrics={"accuracy":acc,"precision":float(pr),"recall":float(re),"f1_score":float(f1),"evaluation_samples":len(yte),"evaluation":"stratified_holdout"}
 else: metrics={"accuracy":None,"precision":None,"recall":None,"f1_score":None,"evaluation":"not_available_small_dataset","note":"Dataset too small for reliable holdout evaluation"}
 pipe.fit(texts,labels);path=MODELS/f"project_{pid}_{uuid.uuid4().hex}.joblib";joblib.dump(pipe,path)
 m=ModelRecord(project_id=pid,algorithm=payload.algorithm,artifact=str(path),metrics=metrics,sample_count=len(texts));db.add(m);p.status="ready";db.commit();db.refresh(m)
 return {"model_id":m.id,"algorithm":m.algorithm,"samples":len(texts),"accuracy":metrics["accuracy"],"metrics":metrics,"status":"completed"}
@app.post("/api/projects/{pid}/predict")
def predict(pid:int,payload:PredictIn,db:Session=Depends(db_session),user:User=Depends(require_user)):
 owned_project(pid,db,user)
 m=db.scalars(select(ModelRecord).where(ModelRecord.project_id==pid).order_by(ModelRecord.created_at.desc())).first()
 if not m: raise HTTPException(404,"Train a model first")
 if not Path(m.artifact).exists(): raise HTTPException(410,"Model artifact missing; retrain after configuring persistent storage")
 pipe=joblib.load(m.artifact);label=str(pipe.predict([payload.text])[0]);confidence=float(max(pipe.predict_proba([payload.text])[0])) if hasattr(pipe,"predict_proba") else None
 return {"prediction":label,"confidence":confidence,"model_id":m.id,"algorithm":m.algorithm}
@app.get("/api/projects/{pid}/models")
def models(pid:int,db:Session=Depends(db_session),user:User=Depends(require_user)):
 owned_project(pid,db,user)
 return [{"id":m.id,"algorithm":m.algorithm,"metrics":m.metrics,"samples":m.sample_count,"created_at":m.created_at.isoformat()} for m in db.scalars(select(ModelRecord).where(ModelRecord.project_id==pid).order_by(ModelRecord.created_at.desc())).all()]
@app.get("/api/projects/{pid}/models/{model_id}/export")
def export_model(pid:int,model_id:int,db:Session=Depends(db_session),user:User=Depends(require_user)):
 owned_project(pid,db,user)
 model=db.scalars(select(ModelRecord).where(ModelRecord.id==model_id,ModelRecord.project_id==pid)).first()
 if not model: raise HTTPException(404,"Model not found")
 path=resolve_model_artifact(model.artifact)
 return FileResponse(path,filename=f"sense-studio-project-{pid}-model-{model_id}.joblib",media_type="application/octet-stream")

from .multimodal import router as multimodal_router
app.include_router(multimodal_router)
